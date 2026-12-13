using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using MongoDB.Bson;
using MongoDB.Driver;
using WeldingThozhilalarSangam.Api.Data;
using WeldingThozhilalarSangam.Api.Models;
using WeldingThozhilalarSangam.Api.Services;

namespace WeldingThozhilalarSangam.Api.Controllers;

[ApiController]
[Route("api/district-officers")]
public sealed class DistrictOfficersController(MongoContext db, DistrictService districts, IPrivateUploadStorage uploads) : ControllerBase
{
    public sealed class ProfileRequest
    {
        public string Name { get; set; } = string.Empty;
        public string District { get; set; } = string.Empty;
        public string Posting { get; set; } = string.Empty;
        public IFormFile? Photo { get; set; }
        public bool IdentityConfirmed { get; set; }
        public bool Active { get; set; } = true;
        public int Order { get; set; }
        public int Revision { get; set; }
    }

    private static object View(DistrictOfficerProfile profile) => new {
        id = profile.Id.ToString(), profile.Name, profile.District, profile.Posting,
        photoUrl = "/api/district-officers/images/" + Path.GetFileName(profile.PhotoPath),
        profile.Active, profile.Order, profile.Revision
    };

    private async Task<string?> ValidateAsync(ProfileRequest request, bool creating)
    {
        if (!request.IdentityConfirmed) return "Confirm the photo, name, district and posting match the client-approved officer.";
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Length > 100 ||
            string.IsNullOrWhiteSpace(request.Posting) || request.Posting.Length > 100 ||
            Regex.IsMatch(request.Name + request.Posting, @"<\s*/?\s*[A-Za-z][^>]*>") ||
            request.Order is < 0 or > 10000 || request.Revision < 0 ||
            await districts.GetByNameAsync(request.District) is null)
            return "Enter a valid officer name, district, posting and display order.";
        return await UploadValidation.ValidateAsync(request.Photo, 3 * 1024 * 1024, "Officer photo", creating);
    }

    private async Task AuditAsync(string subject, string action, string district) =>
        await db.DistrictContentAudits.InsertOneAsync(new DistrictContentAudit {
            ActorId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty,
            SubjectId = subject, Action = action, District = district
        });

    [HttpGet]
    public async Task<IActionResult> PublicProfiles()
    {
        var profiles = await db.DistrictOfficerProfiles.Find(p => p.Active)
            .SortBy(p => p.Order).ThenBy(p => p.Name).Limit(100).ToListAsync();
        return Ok(profiles.Select(View));
    }

    [HttpGet("images/{name}")]
    public async Task<IActionResult> PublicPhoto(string name)
    {
        if (!name.StartsWith("office-", StringComparison.Ordinal) || name != Path.GetFileName(name)) return NotFound();
        if (!await db.DistrictOfficerProfiles.Find(p => p.Active && p.PhotoPath == "/uploads/" + name).AnyAsync()) return NotFound();
        var image = await uploads.ReadAsync(name, HttpContext.RequestAborted);
        if (image is null || !image.ContentType.StartsWith("image/", StringComparison.Ordinal)) return NotFound();
        Response.Headers.CacheControl = "public, max-age=300";
        return File(image.Bytes, image.ContentType);
    }

    [Authorize(Roles = "Admin")]
    [HttpGet("admin")]
    public async Task<IActionResult> AdminProfiles()
    {
        var profiles = await db.DistrictOfficerProfiles.Find(_ => true).SortBy(p => p.Order).ToListAsync();
        Response.Headers.CacheControl = "private, no-store";
        return Ok(profiles.Select(View));
    }

    [Authorize(Roles = "Admin")]
    [HttpPost("admin")]
    [RequestSizeLimit(4 * 1024 * 1024)]
    public async Task<IActionResult> Create([FromForm] ProfileRequest request)
    {
        var error = await ValidateAsync(request, true);
        if (error is not null) return BadRequest(new { message = error });
        var photoPath = await uploads.SaveAsync(request.Photo!, "office", HttpContext.RequestAborted);
        var profile = new DistrictOfficerProfile { Name = request.Name.Trim(), District = request.District.Trim(),
            Posting = request.Posting.Trim(), PhotoPath = photoPath, Order = request.Order, Active = request.Active };
        try { await db.DistrictOfficerProfiles.InsertOneAsync(profile); }
        catch { await uploads.DeleteAsync(photoPath); throw; }
        await AuditAsync(profile.Id.ToString(), "Created district officer profile", profile.District);
        return Ok(View(profile));
    }

    [Authorize(Roles = "Admin")]
    [HttpPut("admin/{id}")]
    [RequestSizeLimit(4 * 1024 * 1024)]
    public async Task<IActionResult> Update(string id, [FromForm] ProfileRequest request)
    {
        if (!ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = "Invalid profile ID." });
        var error = await ValidateAsync(request, false);
        if (error is not null) return BadRequest(new { message = error });
        var current = await db.DistrictOfficerProfiles.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (current is null) return NotFound();
        var newPath = request.Photo is null ? current.PhotoPath :
            await uploads.SaveAsync(request.Photo, "office", HttpContext.RequestAborted);
        var update = Builders<DistrictOfficerProfile>.Update.Set(p => p.Name, request.Name.Trim())
            .Set(p => p.District, request.District.Trim()).Set(p => p.Posting, request.Posting.Trim())
            .Set(p => p.PhotoPath, newPath).Set(p => p.Active, request.Active)
            .Set(p => p.Order, request.Order).Set(p => p.UpdatedAt, DateTime.UtcNow).Inc(p => p.Revision, 1);
        UpdateResult result;
        try { result = await db.DistrictOfficerProfiles.UpdateOneAsync(p => p.Id == objectId && p.Revision == request.Revision, update); }
        catch { if (newPath != current.PhotoPath) await uploads.DeleteAsync(newPath); throw; }
        if (result.MatchedCount != 1) {
            if (newPath != current.PhotoPath) await uploads.DeleteAsync(newPath);
            return Conflict(new { message = "Profile changed. Reload and review before saving." });
        }
        if (newPath != current.PhotoPath) { try { await uploads.DeleteAsync(current.PhotoPath); } catch { /* Old file is no longer publicly referenced. */ } }
        await AuditAsync(id, "Updated district officer profile", request.District);
        return Ok(new { revision = request.Revision + 1 });
    }

    [Authorize(Roles = "Admin")]
    [HttpDelete("admin/{id}")]
    public async Task<IActionResult> Unpublish(string id)
    {
        if (!ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = "Invalid profile ID." });
        var current = await db.DistrictOfficerProfiles.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (current is null) return NotFound();
        await db.DistrictOfficerProfiles.UpdateOneAsync(p => p.Id == objectId,
            Builders<DistrictOfficerProfile>.Update.Set(p => p.Active, false).Inc(p => p.Revision, 1));
        await AuditAsync(id, "Unpublished district officer profile", current.District);
        return NoContent();
    }
}
