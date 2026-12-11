using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace WeldingThozhilalarSangam.Api.Models;

public sealed class BulkIdCardDownloadAudit
{
    [BsonId]
    public ObjectId Id { get; set; } = ObjectId.GenerateNewId();
    public string AdminId { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public int ApprovedCount { get; set; }
    public DateTime TimestampUtc { get; set; } = DateTime.UtcNow;
}
