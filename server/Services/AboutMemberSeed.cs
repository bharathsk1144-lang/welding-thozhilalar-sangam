using System.Text.Json;
using MongoDB.Bson;
using MongoDB.Driver;
using WeldingThozhilalarSangam.Api.Data;
using WeldingThozhilalarSangam.Api.Models;

namespace WeldingThozhilalarSangam.Api.Services;

public static class AboutMemberSeed
{
    private sealed record Entry(string Photo, string Sha256, string Name, string Posting, string? District);

    // Client-approved portraits have verified photo, name and posting mappings; district is optional.
    // SetOnInsert preserves later admin edits, photo replacements and unpublishing.
    public static async Task<bool> SeedAsync(MongoContext db, string contentRoot)
    {
        var manifestPath = Path.Combine(contentRoot, "Assets", "AboutMembers", "manifest.json");
        var entries = JsonSerializer.Deserialize<Entry[]>(await File.ReadAllTextAsync(manifestPath),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
            ?? throw new InvalidOperationException("About member manifest is empty.");
        if (entries.Length != 8 || entries.Where((entry, index) =>
                entry.Photo != $"p{index + 1}.png" || entry.Sha256?.Length != 64 ||
                !entry.Sha256.All(Uri.IsHexDigit) || string.IsNullOrWhiteSpace(entry.Name) ||
                string.IsNullOrWhiteSpace(entry.Posting)).Any())
            throw new InvalidOperationException("About member manifest has invalid photo mappings.");
        foreach (var entry in entries)
        {
            var id = new ObjectId(Convert.FromHexString(entry.Sha256[..24]));
            if (await db.AboutMemberProfiles.Find(p => p.Name == entry.Name && p.Id != id).AnyAsync())
                throw new InvalidOperationException("An existing About profile conflicts with the approved photo manifest.");
            var update = Builders<AboutMemberProfile>.Update
                .SetOnInsert(p => p.Name, entry.Name)
                .SetOnInsert(p => p.Posting, entry.Posting)
                .SetOnInsert(p => p.District, entry.District)
                .SetOnInsert(p => p.PhotoPath, "/images/about-members/" + entry.Photo)
                .SetOnInsert(p => p.SeedKey, entry.Photo)
                .SetOnInsert(p => p.Active, true)
                .SetOnInsert(p => p.Order, Array.IndexOf(entries, entry) + 1)
                .SetOnInsert(p => p.Revision, 0)
                .SetOnInsert(p => p.UpdatedAt, DateTime.UtcNow);
            try
            {
                await db.AboutMemberProfiles.UpdateOneAsync(p => p.Id == id, update,
                    new UpdateOptions { IsUpsert = true });
            }
            catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                // A second instance seeded the same immutable default at startup.
                if (!await db.AboutMemberProfiles.Find(p => p.Id == id).AnyAsync()) throw;
            }
        }
        return true;
    }
}
