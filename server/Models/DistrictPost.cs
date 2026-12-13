using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace WeldingThozhilalarSangam.Api.Models;

public sealed class DistrictPost
{
    [BsonId] public ObjectId Id { get; set; } = ObjectId.GenerateNewId();
    public string EditorId { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public string Kind { get; set; } = "Event";
    public string Title { get; set; } = string.Empty;
    public DateTime EventDate { get; set; }
    public string Location { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public List<string> ImagePaths { get; set; } = [];
    public string Status { get; set; } = "Pending";
    public int Revision { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class DistrictContentAudit
{
    [BsonId] public ObjectId Id { get; set; } = ObjectId.GenerateNewId();
    public string ActorId { get; set; } = string.Empty;
    public string SubjectId { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public DateTime TimestampUtc { get; set; } = DateTime.UtcNow;
}
