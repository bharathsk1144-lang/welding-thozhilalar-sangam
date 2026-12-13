using Microsoft.Extensions.Options;
using MongoDB.Driver;
using WeldingThozhilalarSangam.Api.Models;
using WeldingThozhilalarSangam.Api.Services;

namespace WeldingThozhilalarSangam.Api.Data;

public sealed class MongoContext
{
    public MongoContext(IOptions<MongoDbSettings> settings)
    {
        var client = new MongoClient(settings.Value.ConnectionString);
        var database = client.GetDatabase(settings.Value.DatabaseName);

        Users = database.GetCollection<UserRegistration>("Users");
        Districts = database.GetCollection<District>("Districts");
        PrivateUploads = database.GetCollection<PrivateUploadRecord>("PrivateUploads");
        MemberSequences = database.GetCollection<MemberSequence>("MemberSequences");
        WebsiteContents = database.GetCollection<WebsiteContent>("WebsiteContents");
        AadhaarRevealAudits = database.GetCollection<AadhaarRevealAudit>("AadhaarRevealAudits");
        BulkIdCardDownloadAudits = database.GetCollection<BulkIdCardDownloadAudit>("BulkIdCardDownloadAudits");
        DistrictPosts = database.GetCollection<DistrictPost>("DistrictPosts");
        DistrictContentAudits = database.GetCollection<DistrictContentAudit>("DistrictContentAudits");
        DistrictOfficerProfiles = database.GetCollection<DistrictOfficerProfile>("DistrictOfficerProfiles");
        AboutMemberProfiles = database.GetCollection<AboutMemberProfile>("AboutMemberProfiles");
    }

    public IMongoCollection<UserRegistration> Users { get; }
    public IMongoCollection<District> Districts { get; }
    public IMongoCollection<PrivateUploadRecord> PrivateUploads { get; }
    public IMongoCollection<MemberSequence> MemberSequences { get; }
    public IMongoCollection<WebsiteContent> WebsiteContents { get; }
    public IMongoCollection<AadhaarRevealAudit> AadhaarRevealAudits { get; }
    public IMongoCollection<BulkIdCardDownloadAudit> BulkIdCardDownloadAudits { get; }
    public IMongoCollection<DistrictPost> DistrictPosts { get; }
    public IMongoCollection<DistrictContentAudit> DistrictContentAudits { get; }
    public IMongoCollection<DistrictOfficerProfile> DistrictOfficerProfiles { get; }
    public IMongoCollection<AboutMemberProfile> AboutMemberProfiles { get; }

    public async Task EnsureIndexesAsync()
    {
        var districtNameIndex = new CreateIndexModel<District>(
            Builders<District>.IndexKeys.Ascending(district => district.Name),
            new CreateIndexOptions { Unique = true, Name = "ux_districts_name" });

        var memberIdIndex = new CreateIndexModel<UserRegistration>(
            Builders<UserRegistration>.IndexKeys.Ascending(user => user.MemberId),
            new CreateIndexOptions<UserRegistration> { Unique = true, Name = "ux_users_new_member_id", PartialFilterExpression = Builders<UserRegistration>.Filter.Eq(u => u.IdSchemeVersion, 2) });

        await MobileIndexMigration.EnsureReadyAsync(Users);
        await Users.Indexes.CreateOneAsync(memberIdIndex);
        await Districts.Indexes.CreateOneAsync(districtNameIndex);
        await DistrictPosts.Indexes.CreateOneAsync(new CreateIndexModel<DistrictPost>(
            Builders<DistrictPost>.IndexKeys.Ascending(p => p.Status).Ascending(p => p.District).Descending(p => p.EventDate),
            new CreateIndexOptions { Name = "ix_district_posts_public" }));
    }
}
