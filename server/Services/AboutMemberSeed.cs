using System.Text.Json;
using MongoDB.Bson;
using MongoDB.Driver;
using WeldingThozhilalarSangam.Api.Data;
using WeldingThozhilalarSangam.Api.Models;

namespace WeldingThozhilalarSangam.Api.Services;

public static class AboutMemberSeed
{
    private sealed record Entry(string Photo, string Sha256, string Name, string Posting, string? District);

    // Defaults are read without a database write. Stored admin edits override these profiles.
    public static IReadOnlyList<AboutMemberProfile> LoadDefaults(string contentRoot)
    {
        var manifestPath = Path.Combine(contentRoot, "Assets", "AboutMembers", "manifest.json");
        var entries = JsonSerializer.Deserialize<Entry[]>(File.ReadAllText(manifestPath),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
            ?? throw new InvalidOperationException("About member manifest is empty.");
        if (entries.Length != 8 || entries.Where((entry, index) =>
                entry.Photo != $"p{index + 1}.png" || entry.Sha256?.Length != 64 ||
                !entry.Sha256.All(Uri.IsHexDigit) || string.IsNullOrWhiteSpace(entry.Name) ||
                string.IsNullOrWhiteSpace(entry.Posting)).Any())
            throw new InvalidOperationException("About member manifest has invalid photo mappings.");
        return entries.Select((entry, index) => new AboutMemberProfile {
            Id = new ObjectId(Convert.FromHexString(entry.Sha256[..24])),
            Name = entry.Name, Posting = entry.Posting, District = entry.District,
            PhotoPath = "/images/about-members/" + entry.Photo, SeedKey = entry.Photo,
            Active = true, Order = index + 1, Revision = 0
        }).ToArray();
    }

    // Isolated tests can import defaults explicitly; production startup does not call this.
    public static async Task<bool> SeedAsync(MongoContext db, string contentRoot)
    {
        var entries = LoadDefaults(contentRoot);
        foreach (var entry in entries)
        {
            if (await db.AboutMemberProfiles.Find(p => p.Name == entry.Name && p.Id != entry.Id).AnyAsync())
                throw new InvalidOperationException("An existing About profile conflicts with the approved photo manifest.");
            var update = Builders<AboutMemberProfile>.Update
                .SetOnInsert(p => p.Name, entry.Name)
                .SetOnInsert(p => p.Posting, entry.Posting)
                .SetOnInsert(p => p.District, entry.District)
                .SetOnInsert(p => p.PhotoPath, entry.PhotoPath)
                .SetOnInsert(p => p.SeedKey, entry.SeedKey)
                .SetOnInsert(p => p.Active, true)
                .SetOnInsert(p => p.Order, entry.Order)
                .SetOnInsert(p => p.Revision, 0)
                .SetOnInsert(p => p.UpdatedAt, DateTime.UtcNow);
            try
            {
                await db.AboutMemberProfiles.UpdateOneAsync(p => p.Id == entry.Id, update,
                    new UpdateOptions { IsUpsert = true });
            }
            catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                // Another isolated test worker inserted the same default.
                if (!await db.AboutMemberProfiles.Find(p => p.Id == entry.Id).AnyAsync()) throw;
            }
        }
        return true;
    }
}
