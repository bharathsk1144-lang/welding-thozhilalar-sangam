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
[Route("api/about-members")]
public sealed class AboutMembersController(MongoContext db, IPrivateUploadStorage uploads, IWebHostEnvironment environment) : ControllerBase
{
    public sealed class ProfileRequest
    {
        public string Name { get; set; } = string.Empty;
        public string Posting { get; set; } = string.Empty;
        public string? District { get; set; }
        public IFormFile? Photo { get; set; }
        public bool IdentityConfirmed { get; set; }
        public bool Active { get; set; } = true;
        public int Order { get; set; }
        public int Revision { get; set; }
    }

    private static object View(AboutMemberProfile p) => new {
        id = p.Id.ToString(), p.Name, p.Posting, p.District,
        photoUrl = p.PhotoPath.StartsWith("/images/about-members/", StringComparison.Ordinal)
            ? p.PhotoPath : "/api/about-members/images/" + Path.GetFileName(p.PhotoPath),
        p.Active, p.Order, p.Revision
    };

    private static async Task<string?> ValidateAsync(ProfileRequest p, bool creating)
    {
        if (!p.IdentityConfirmed) return "Confirm that the photo matches the client-approved name, posting and district when supplied.";
        if (string.IsNullOrWhiteSpace(p.Name) || p.Name.Length > 100 ||
            string.IsNullOrWhiteSpace(p.Posting) || p.Posting.Length > 100 ||
            p.District?.Length > 100 || p.Order is < 0 or > 10000 || p.Revision < 0 ||
            Regex.IsMatch(p.Name + p.Posting + p.District, @"<\s*/?\s*[A-Za-z][^>]*>"))
            return "Enter a valid name, posting, optional district and display order.";
        return await UploadValidation.ValidateAsync(p.Photo, 3 * 1024 * 1024, "Member portrait", creating);
    }

    private async Task AuditAsync(string subject, string action, string? district) =>
        await db.DistrictContentAudits.InsertOneAsync(new DistrictContentAudit {
            ActorId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty,
            SubjectId = subject, Action = action, District = district ?? string.Empty
        });

    private async Task<List<AboutMemberProfile>> AllProfilesAsync()
    {
        var defaults = AboutMemberSeed.LoadDefaults(environment.ContentRootPath);
        var stored = await db.AboutMemberProfiles.Find(_ => true).ToListAsync();
        var byId = stored.ToDictionary(profile => profile.Id);
        var defaultIds = defaults.Select(profile => profile.Id).ToHashSet();
        return defaults.Select(profile => byId.GetValueOrDefault(profile.Id) ?? profile)
            .Concat(stored.Where(profile => !defaultIds.Contains(profile.Id)))
            .OrderBy(profile => profile.Order).ThenBy(profile => profile.Name).ToList();
    }

    [HttpGet]
    public async Task<IActionResult> PublicProfiles()
    {
        return Ok((await AllProfilesAsync()).Where(profile => profile.Active).Take(100).Select(View));
    }

    [HttpGet("images/{name}")]
    public async Task<IActionResult> PublicPhoto(string name)
    {
        if (!name.StartsWith("about-member-", StringComparison.Ordinal) || name != Path.GetFileName(name)) return NotFound();
        if (!await db.AboutMemberProfiles.Find(p => p.Active && p.PhotoPath == "/uploads/" + name).AnyAsync()) return NotFound();
        var image = await uploads.ReadAsync(name, HttpContext.RequestAborted);
        if (image is null || !image.ContentType.StartsWith("image/", StringComparison.Ordinal)) return NotFound();
        Response.Headers.CacheControl = "public, max-age=300";
        return File(image.Bytes, image.ContentType);
    }

    [Authorize(Roles = "Admin")]
    [HttpGet("admin")]
    public async Task<IActionResult> AdminProfiles()
    {
        var profiles = await AllProfilesAsync();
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
        var photoPath = await uploads.SaveAsync(request.Photo!, "about-member", HttpContext.RequestAborted);
        var profile = new AboutMemberProfile { Name = request.Name.Trim(), Posting = request.Posting.Trim(),
            District = string.IsNullOrWhiteSpace(request.District) ? null : request.District.Trim(),
            PhotoPath = photoPath, Order = request.Order, Active = request.Active };
        try { await db.AboutMemberProfiles.InsertOneAsync(profile); }
        catch { await uploads.DeleteAsync(photoPath); throw; }
        await AuditAsync(profile.Id.ToString(), "Created About member profile", profile.District);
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
        var current = await db.AboutMemberProfiles.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (current is null)
        {
            var original = AboutMemberSeed.LoadDefaults(environment.ContentRootPath).FirstOrDefault(p => p.Id == objectId);
            if (original is null) return NotFound();
            if (request.Revision != 0) return Conflict(new { message = "Profile changed. Reload and review before saving." });
            var initialPath = request.Photo is null ? original.PhotoPath :
                await uploads.SaveAsync(request.Photo, "about-member", HttpContext.RequestAborted);
            var firstEdit = new AboutMemberProfile { Id = objectId, SeedKey = original.SeedKey,
                Name = request.Name.Trim(), Posting = request.Posting.Trim(),
                District = string.IsNullOrWhiteSpace(request.District) ? null : request.District.Trim(),
                PhotoPath = initialPath, Active = request.Active, Order = request.Order, Revision = 1 };
            try { await db.AboutMemberProfiles.InsertOneAsync(firstEdit); }
            catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                if (initialPath != original.PhotoPath) await uploads.DeleteAsync(initialPath);
                return Conflict(new { message = "Profile changed. Reload and review before saving." });
            }
            catch
            {
                if (initialPath != original.PhotoPath) await uploads.DeleteAsync(initialPath);
                throw;
            }
            await AuditAsync(id, "Updated About member profile", firstEdit.District);
            return Ok(new { revision = firstEdit.Revision });
        }
        var newPath = request.Photo is null ? current.PhotoPath :
            await uploads.SaveAsync(request.Photo, "about-member", HttpContext.RequestAborted);
        var update = Builders<AboutMemberProfile>.Update.Set(p => p.Name, request.Name.Trim())
            .Set(p => p.Posting, request.Posting.Trim())
            .Set(p => p.District, string.IsNullOrWhiteSpace(request.District) ? null : request.District.Trim())
            .Set(p => p.PhotoPath, newPath).Set(p => p.Active, request.Active)
            .Set(p => p.Order, request.Order).Set(p => p.UpdatedAt, DateTime.UtcNow).Inc(p => p.Revision, 1);
        UpdateResult result;
        try { result = await db.AboutMemberProfiles.UpdateOneAsync(p => p.Id == objectId && p.Revision == request.Revision, update); }
        catch { if (newPath != current.PhotoPath) await uploads.DeleteAsync(newPath); throw; }
        if (result.MatchedCount != 1) {
            if (newPath != current.PhotoPath) await uploads.DeleteAsync(newPath);
            return Conflict(new { message = "Profile changed. Reload and review before saving." });
        }
        if (newPath != current.PhotoPath) { try { await uploads.DeleteAsync(current.PhotoPath); } catch { /* Old file is no longer publicly referenced. */ } }
        await AuditAsync(id, "Updated About member profile", request.District);
        return Ok(new { revision = request.Revision + 1 });
    }

    [Authorize(Roles = "Admin")]
    [HttpDelete("admin/{id}")]
    public async Task<IActionResult> Unpublish(string id)
    {
        if (!ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = "Invalid profile ID." });
        var current = await db.AboutMemberProfiles.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (current is null)
        {
            var original = AboutMemberSeed.LoadDefaults(environment.ContentRootPath).FirstOrDefault(p => p.Id == objectId);
            if (original is null) return NotFound();
            original.Active = false;
            original.Revision = 1;
            try { await db.AboutMemberProfiles.InsertOneAsync(original); }
            catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                return Conflict(new { message = "Profile changed. Reload and review before unpublishing." });
            }
            await AuditAsync(id, "Unpublished About member profile", original.District);
            return NoContent();
        }
        await db.AboutMemberProfiles.UpdateOneAsync(p => p.Id == objectId,
            Builders<AboutMemberProfile>.Update.Set(p => p.Active, false).Inc(p => p.Revision, 1));
        await AuditAsync(id, "Unpublished About member profile", current.District);
        return NoContent();
    }
}
