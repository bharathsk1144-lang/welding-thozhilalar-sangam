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
[Route("api/district-content")]
public sealed class DistrictContentController(MongoContext db, DistrictService districts, IPrivateUploadStorage uploads) : ControllerBase
{
    public sealed record PostRequest(string Kind, string Title, DateTime EventDate, string Location, string Description, int Revision = 0);
    public sealed record ModerationRequest(string Decision, int Revision);

    private static bool ValidText(string? value, int max, bool required = true) =>
        value is not null && value.Length <= max && (!required || !string.IsNullOrWhiteSpace(value)) &&
        !Regex.IsMatch(value, @"<\s*/?\s*[A-Za-z][^>]*>|[\x00-\x08\x0B\x0C\x0E-\x1F]");

    private static string? Validate(PostRequest? post)
    {
        if (post is null || post.Kind is not ("Event" or "News") ||
            !ValidText(post.Title, 150) || !ValidText(post.Location, 120) ||
            !ValidText(post.Description, 4000) ||
            post.EventDate.Year is < 2020 or > 2100 || post.Revision < 0)
            return "Enter a valid kind, title, date, location and plain-text description.";
        return null;
    }

    private static object PublicView(DistrictPost post) => new {
        id = post.Id.ToString(), post.District, post.Kind, post.Title, post.EventDate,
        post.Location, post.Description,
        imageUrls = post.ImagePaths.Select(path => "/api/district-content/images/" + Path.GetFileName(path)).ToArray()
    };

    private async Task<UserRegistration?> EditorAsync()
    {
        if (!User.IsInRole("Member")) return null;
        var id = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(id)) return null;
        var member = await db.Users.Find(u => u.Id == id).FirstOrDefaultAsync();
        return member is not null && UserService.IsApproved(member) &&
            !string.IsNullOrWhiteSpace(member.DistrictContentEditorDistrict) &&
            member.DistrictContentEditorDistrict == member.District ? member : null;
    }

    private async Task AuditAsync(string subject, string action, string district) =>
        await db.DistrictContentAudits.InsertOneAsync(new DistrictContentAudit {
            ActorId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty,
            SubjectId = subject, Action = action, District = district
        });

    [HttpGet("posts")]
    public async Task<IActionResult> PublicPosts([FromQuery] string? district, [FromQuery] int page = 1)
    {
        if (page is < 1 or > 10000) return BadRequest(new { message = "Invalid page." });
        if (!string.IsNullOrWhiteSpace(district) && await districts.GetByNameAsync(district) is null)
            return BadRequest(new { message = "Invalid district." });
        var filter = Builders<DistrictPost>.Filter.Eq(p => p.Status, "Approved");
        if (!string.IsNullOrWhiteSpace(district)) filter &= Builders<DistrictPost>.Filter.Eq(p => p.District, district.Trim());
        var total = await db.DistrictPosts.CountDocumentsAsync(filter);
        var posts = await db.DistrictPosts.Find(filter).SortByDescending(p => p.EventDate)
            .Skip((page - 1) * 12).Limit(12).ToListAsync();
        return Ok(new { items = posts.Select(PublicView), total, page, pageSize = 12 });
    }

    [HttpGet("images/{name}")]
    public async Task<IActionResult> PublicImage(string name)
    {
        if (!name.StartsWith("content-", StringComparison.Ordinal) || name != Path.GetFileName(name)) return NotFound();
        var path = "/uploads/" + name;
        if (!await db.DistrictPosts.Find(p => p.Status == "Approved" && p.ImagePaths.Contains(path)).AnyAsync()) return NotFound();
        var image = await uploads.ReadAsync(name, HttpContext.RequestAborted);
        if (image is null || !image.ContentType.StartsWith("image/", StringComparison.Ordinal)) return NotFound();
        Response.Headers.CacheControl = "public, max-age=300";
        return File(image.Bytes, image.ContentType);
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("review-images/{name}")]
    public async Task<IActionResult> ReviewImage(string name)
    {
        if (!name.StartsWith("content-", StringComparison.Ordinal) || name != Path.GetFileName(name)) return NotFound();
        var path = "/uploads/" + name;
        var editor = User.IsInRole("Admin") ? null : await EditorAsync();
        if (!User.IsInRole("Admin") && editor is null) return Forbid();
        var filter = Builders<DistrictPost>.Filter.AnyEq(p => p.ImagePaths, path);
        if (editor is not null)
            filter &= Builders<DistrictPost>.Filter.Eq(p => p.EditorId, editor.Id) &
                Builders<DistrictPost>.Filter.Eq(p => p.District, editor.District);
        if (!await db.DistrictPosts.Find(filter).AnyAsync()) return NotFound();
        var image = await uploads.ReadAsync(name, HttpContext.RequestAborted);
        if (image is null || !image.ContentType.StartsWith("image/", StringComparison.Ordinal)) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        return File(image.Bytes, image.ContentType);
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("editor/me")]
    public async Task<IActionResult> EditorIdentity()
    {
        var editor = await EditorAsync();
        if (editor is null) return Forbid();
        return Ok(new { district = editor.District, name = editor.Name });
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("editor/posts")]
    public async Task<IActionResult> MyPosts()
    {
        var editor = await EditorAsync();
        if (editor is null) return Forbid();
        var posts = await db.DistrictPosts.Find(p => p.EditorId == editor.Id && p.District == editor.District && p.Status != "Removed")
            .SortByDescending(p => p.CreatedAt).Limit(100).ToListAsync();
        Response.Headers.CacheControl = "private, no-store";
        return Ok(posts.Select(p => new { id = p.Id.ToString(), p.Kind, p.Title, p.EventDate, p.Location,
            p.Description, p.District, p.Status, p.Revision,
            imageUrls = p.ImagePaths.Select(path => "/api/district-content/images/" + Path.GetFileName(path)) }));
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpPost("editor/posts")]
    public async Task<IActionResult> Create([FromBody] PostRequest? request)
    {
        var editor = await EditorAsync();
        if (editor is null) return Forbid();
        var error = Validate(request);
        if (error is not null) return BadRequest(new { message = error });
        var post = new DistrictPost { EditorId = editor.Id!, District = editor.District,
            Kind = request!.Kind, Title = request.Title.Trim(), EventDate = request.EventDate,
            Location = request.Location.Trim(), Description = request.Description.Trim() };
        await db.DistrictPosts.InsertOneAsync(post);
        await AuditAsync(post.Id.ToString(), "Created pending post", post.District);
        return Ok(new { id = post.Id.ToString(), post.Status, post.Revision });
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpPut("editor/posts/{id}")]
    public async Task<IActionResult> Edit(string id, [FromBody] PostRequest? request)
    {
        var editor = await EditorAsync();
        if (editor is null) return Forbid();
        var error = Validate(request);
        if (error is not null || !ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = error ?? "Invalid post ID." });
        var filter = Builders<DistrictPost>.Filter.Eq(p => p.Id, objectId) &
            Builders<DistrictPost>.Filter.Eq(p => p.EditorId, editor.Id) &
            Builders<DistrictPost>.Filter.Eq(p => p.District, editor.District) &
            Builders<DistrictPost>.Filter.Eq(p => p.Revision, request!.Revision) &
            Builders<DistrictPost>.Filter.Ne(p => p.Status, "Removed");
        var update = Builders<DistrictPost>.Update.Set(p => p.Kind, request.Kind)
            .Set(p => p.Title, request.Title.Trim()).Set(p => p.EventDate, request.EventDate)
            .Set(p => p.Location, request.Location.Trim()).Set(p => p.Description, request.Description.Trim())
            .Set(p => p.Status, "Pending").Set(p => p.UpdatedAt, DateTime.UtcNow).Inc(p => p.Revision, 1);
        var result = await db.DistrictPosts.UpdateOneAsync(filter, update);
        if (result.MatchedCount != 1) return Conflict(new { message = "Post changed or is outside your district. Reload." });
        await AuditAsync(id, "Edited post; returned to review", editor.District);
        return Ok(new { status = "Pending", revision = request.Revision + 1 });
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpPost("editor/posts/{id}/photos")]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<IActionResult> AddPhoto(string id, IFormFile? image)
    {
        var editor = await EditorAsync();
        if (editor is null) return Forbid();
        if (!ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = "Invalid post ID." });
        var error = await UploadValidation.ValidateAsync(image, 5 * 1024 * 1024, "Event or news photo");
        if (error is not null) return BadRequest(new { message = error });
        var post = await db.DistrictPosts.Find(p => p.Id == objectId && p.EditorId == editor.Id &&
            p.District == editor.District && p.Status != "Removed").FirstOrDefaultAsync();
        if (post is null) return NotFound();
        if (post.ImagePaths.Count >= 4) return BadRequest(new { message = "Maximum four photos per post." });
        var path = await uploads.SaveAsync(image!, "content", HttpContext.RequestAborted);
        var filter = Builders<DistrictPost>.Filter.Eq(p => p.Id, objectId) &
            Builders<DistrictPost>.Filter.Eq(p => p.EditorId, editor.Id) &
            Builders<DistrictPost>.Filter.Eq(p => p.District, editor.District) &
            Builders<DistrictPost>.Filter.Eq(p => p.Revision, post.Revision) &
            Builders<DistrictPost>.Filter.Ne(p => p.Status, "Removed") &
            Builders<DistrictPost>.Filter.SizeLt(p => p.ImagePaths, 4);
        UpdateResult result;
        try { result = await db.DistrictPosts.UpdateOneAsync(filter, Builders<DistrictPost>.Update
            .Push(p => p.ImagePaths, path).Set(p => p.Status, "Pending").Set(p => p.UpdatedAt, DateTime.UtcNow)
            .Inc(p => p.Revision, 1)); }
        catch { await uploads.DeleteAsync(path); throw; }
        if (result.MatchedCount != 1) { await uploads.DeleteAsync(path); return Conflict(new { message = "Post changed. Reload and retry the photo." }); }
        await AuditAsync(id, "Added photo; returned to review", editor.District);
        return Ok(new { revision = post.Revision + 1 });
    }

    [Authorize(Roles = "Admin")]
    [HttpGet("admin/posts")]
    public async Task<IActionResult> AdminPosts([FromQuery] string? status = null)
    {
        var filter = status is "Pending" or "Approved" or "Rejected" or "Removed"
            ? Builders<DistrictPost>.Filter.Eq(p => p.Status, status)
            : Builders<DistrictPost>.Filter.Empty;
        var posts = await db.DistrictPosts.Find(filter).SortByDescending(p => p.UpdatedAt).Limit(200).ToListAsync();
        Response.Headers.CacheControl = "private, no-store";
        return Ok(posts.Select(p => new { id = p.Id.ToString(), p.EditorId, p.District, p.Kind,
            p.Title, p.EventDate, p.Location, p.Description, p.Status, p.Revision,
            imageUrls = p.ImagePaths.Select(path => "/api/district-content/images/" + Path.GetFileName(path)) }));
    }

    [Authorize(Roles = "Admin")]
    [HttpPut("admin/posts/{id}")]
    public async Task<IActionResult> AdminEdit(string id, [FromBody] PostRequest? request)
    {
        var error = Validate(request);
        if (error is not null || !ObjectId.TryParse(id, out var objectId)) return BadRequest(new { message = error ?? "Invalid post ID." });
        var post = await db.DistrictPosts.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (post is null) return NotFound();
        var revision = request!.Revision;
        var result = await db.DistrictPosts.UpdateOneAsync(p => p.Id == objectId && p.Revision == revision && p.Status != "Removed",
            Builders<DistrictPost>.Update.Set(p => p.Kind, request.Kind).Set(p => p.Title, request.Title.Trim())
                .Set(p => p.EventDate, request.EventDate).Set(p => p.Location, request.Location.Trim())
                .Set(p => p.Description, request.Description.Trim()).Set(p => p.Status, "Pending")
                .Set(p => p.UpdatedAt, DateTime.UtcNow).Inc(p => p.Revision, 1));
        if (result.MatchedCount != 1) return Conflict(new { message = "Post changed. Reload." });
        await AuditAsync(id, "Admin edited post; returned to review", post.District);
        return Ok(new { status = "Pending", revision = request.Revision + 1 });
    }

    [Authorize(Roles = "Admin")]
    [HttpPut("admin/posts/{id}/moderate")]
    public async Task<IActionResult> Moderate(string id, [FromBody] ModerationRequest request)
    {
        if (!ObjectId.TryParse(id, out var objectId) || request.Decision is not ("Approved" or "Rejected" or "Removed"))
            return BadRequest(new { message = "Invalid post or decision." });
        var post = await db.DistrictPosts.Find(p => p.Id == objectId).FirstOrDefaultAsync();
        if (post is null) return NotFound();
        var result = await db.DistrictPosts.UpdateOneAsync(p => p.Id == objectId && p.Revision == request.Revision && p.Status != "Removed",
            Builders<DistrictPost>.Update.Set(p => p.Status, request.Decision)
                .Set(p => p.UpdatedAt, DateTime.UtcNow).Inc(p => p.Revision, 1));
        if (result.MatchedCount != 1) return Conflict(new { message = "Post changed. Reload." });
        await AuditAsync(id, "Admin " + request.Decision.ToLowerInvariant() + " post", post.District);
        return Ok(new { status = request.Decision, revision = request.Revision + 1 });
    }
}
