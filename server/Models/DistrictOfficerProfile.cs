using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace WeldingThozhilalarSangam.Api.Models;

public sealed class DistrictOfficerProfile
{
    [BsonId] public ObjectId Id { get; set; } = ObjectId.GenerateNewId();
    public string Name { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public string Posting { get; set; } = string.Empty;
    public string PhotoPath { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
    public int Order { get; set; }
    public int Revision { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
