using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace WeldingThozhilalarSangam.Api.Models;

public sealed class UserRegistration
{
    [BsonId]
    [BsonRepresentation(BsonType.ObjectId)]
    public string? Id { get; set; }

    public string Username { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string CanonicalMobile { get; set; } = string.Empty;
    // Null preserves existing members without rewriting their records.
    public bool? MobileVerified { get; set; }
    [System.Text.Json.Serialization.JsonIgnore]
    public string PasswordHash { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Posting { get; set; } = "MEMBER";
    public string Gender { get; set; } = string.Empty;
    public string Occupation { get; set; } = string.Empty;
    // Granted by an admin only. Empty means no district content access.
    public string DistrictContentEditorDistrict { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public DateTime DateOfBirth { get; set; }
    public string BloodGroup { get; set; } = string.Empty;
    public string FatherName { get; set; } = string.Empty;
    public string PermanentAddress { get; set; } = string.Empty;
    public string Pincode { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public string AadhaarPhotoPath { get; set; } = string.Empty;
    [System.Text.Json.Serialization.JsonIgnore]
    public string AadhaarNumberCiphertext { get; set; } = string.Empty;
    public string ProfilePhotoPath { get; set; } = string.Empty;
    public string ProfilePhotoReviewStatus { get; set; } = "Needs review";
    public string AadhaarReviewStatus { get; set; } = "Needs review";
    public string DocumentCorrectionRequest { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string PaymentStatus { get; set; } = "Not Required";
    public string PaymentTransactionId { get; set; } = string.Empty;
    public string PaymentProofUrl { get; set; } = string.Empty;
    public DateTime? PaymentSubmittedAt { get; set; }
    public DateTime? PaymentVerifiedAt { get; set; }
    public string PaymentVerifiedBy { get; set; } = string.Empty;
    public string MemberId { get; set; } = string.Empty;
    public int? IdSchemeVersion { get; set; }
    public DateTime? CardExpiresAt { get; set; }
    public string Status { get; set; } = "Active Member";
    public string VerificationStatus { get; set; } = "Pending";
    public DateTime? ApprovedAt { get; set; }
    public DateTime? ApprovalDecidedAt { get; set; }
    public string ApprovalDecidedBy { get; set; } = string.Empty;
    public DateTime? VerifiedAt { get; set; }
    public string VerifiedBy { get; set; } = string.Empty;
    public bool ConsentAccepted { get; set; }
    public DateTime? ConsentAcceptedAt { get; set; }
    public string? ConsentPolicyVersion { get; set; }
    public string RegistrationSource { get; set; } = "Public";
    public string RegisteredByAdminId { get; set; } = string.Empty;
    public string MobileVerificationMethod { get; set; } = string.Empty;
    public string MobileVerificationReason { get; set; } = string.Empty;
    public bool DistrictWhatsAppFollowUpRequired { get; set; }
    public List<MemberEditAudit> EditHistory { get; set; } = [];
}

public sealed class MemberEditAudit
{
    public string AdminId { get; set; } = string.Empty;
    public string MemberId { get; set; } = string.Empty;
    public DateTime Timestamp { get; set; }
    public Dictionary<string, MemberEditChange> Changes { get; set; } = [];
}

public sealed class MemberEditChange
{
    public string OldValue { get; set; } = string.Empty;
    public string NewValue { get; set; } = string.Empty;
}
