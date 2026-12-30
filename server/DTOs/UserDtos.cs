using Microsoft.AspNetCore.Http;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace WeldingThozhilalarSangam.Api.DTOs;

public sealed class RegisterUserRequest
{
    public string? VerificationToken { get; set; }
    public string AssistedVerificationMethod { get; set; } = string.Empty;
    public string AssistedVerificationReason { get; set; } = string.Empty;
    public string? Posting { get; set; }
    public string? Gender { get; set; }
    public string? Occupation { get; set; }
    public string Username { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public DateTime DateOfBirth { get; set; }
    public string BloodGroup { get; set; } = string.Empty;
    public string FatherName { get; set; } = string.Empty;
    public string PermanentAddress { get; set; } = string.Empty;
    public string Pincode { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    public bool HasJoinedWhatsAppGroup { get; set; }
    public bool DistrictGroupFollowUpAcknowledged { get; set; }
    public bool ConsentAccepted { get; set; }
    public string ConsentPolicyVersion { get; set; } = string.Empty;
    public string? AadhaarNumber { get; set; }
    public IFormFile? ProfilePhoto { get; set; }
}

public sealed class EditMemberRequest
{
    public string? Posting { get; set; }
    public string Name { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public DateTime DateOfBirth { get; set; }
    public string BloodGroup { get; set; } = string.Empty;
    public string FatherName { get; set; } = string.Empty;
    public string PermanentAddress { get; set; } = string.Empty;
    public string Pincode { get; set; } = string.Empty;
    public string District { get; set; } = string.Empty;
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? UnexpectedFields { get; set; }
}

public sealed record UserListItemDto(
    string Id,
    string Name,
    string Username,
    string PhoneNumber,
    string District,
    string MemberId,
    DateTime CreatedAt,
    string IdCardStatus) : IMemberIdView
{
    public string Posting { get; set; } = "MEMBER";
    public string ApprovalStatus { get; set; } = "Pending";
    public string? ProfilePhotoPath { get; set; }
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}

public sealed record UserDetailsDto(
    string Id,
    string Username,
    string PhoneNumber,
    string Location,
    string Name,
    DateTime DateOfBirth,
    string BloodGroup,
    string FatherName,
    string PermanentAddress,
    string Pincode,
    string District,
    string AadhaarPhotoPath,
    string ProfilePhotoPath,
    DateTime CreatedAt,
    string PaymentStatus,
    string PaymentTransactionId,
    string PaymentProofUrl,
    DateTime? PaymentSubmittedAt,
    DateTime? PaymentVerifiedAt,
    string PaymentVerifiedBy,
    string MemberId,
    string IdCardStatus,
    string Status,
    string VerificationStatus,
    DateTime? VerifiedAt,
    string VerifiedBy,
    bool ConsentAccepted,
    DateTime? ConsentAcceptedAt,
    string ProfilePhotoReviewStatus = "Needs review",
    string AadhaarReviewStatus = "Needs review",
    string DocumentCorrectionRequest = "") : IMemberIdView
{
    public string Posting { get; set; } = "MEMBER";
    public string DistrictContentEditorDistrict { get; set; } = string.Empty;
    public DateTime? ApprovalDecidedAt { get; set; }
    public string ApprovalDecidedBy { get; set; } = string.Empty;
    public string AadhaarNumberMasked { get; set; } = string.Empty;
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
    public string RegistrationSource { get; set; } = "Public";
    public string RegisteredByAdminId { get; set; } = string.Empty;
    public string MobileVerificationMethod { get; set; } = string.Empty;
    public string MobileVerificationReason { get; set; } = string.Empty;
    public bool DistrictWhatsAppFollowUpRequired { get; set; }
    public string Gender { get; set; } = string.Empty;
    public string Occupation { get; set; } = string.Empty;
}

public sealed class SubmitPaymentRequest
{
    public string UserId { get; set; } = string.Empty;
    public string PaymentTransactionId { get; set; } = string.Empty;
    public IFormFile? PaymentProof { get; set; }
}

public sealed record PaymentPendingDto(
    string Id,
    string Name,
    string PhoneNumber,
    string District,
    DateTime CreatedAt,
    string PaymentStatus,
    string PaymentTransactionId,
    string PaymentProofUrl,
    DateTime? PaymentSubmittedAt);

public sealed record PaymentActionResponse(string Message, string PaymentStatus, string MemberId) : IMemberIdView
{
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}

public sealed class UserLoginRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public sealed record UserLoginResponse(
    string UserId,
    string MemberId,
    string Name,
    string Phone,
    string District,
    string Token,
    DateTime ExpiresAt) : IMemberIdView
{
    public string DistrictContentEditorDistrict { get; set; } = string.Empty;
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}

public sealed class ForgotPasswordSendOtpRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
}

public sealed class ForgotPasswordResetRequest
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string VerificationToken { get; set; } = string.Empty;
    public string NewPassword { get; set; } = string.Empty;
}

public sealed record MemberVerificationDto(
    string Name,
    string MemberId,
    string District,
    string Status,
    string VerificationStatus,
    string Validity,
    string Message) : IMemberIdView
{
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}

public sealed record IdCardDto(
    string Id,
    string Name,
    string FatherName,
    DateTime DateOfBirth,
    string BloodGroup,
    string District,
    string PhoneNumber,
    string PermanentAddress,
    string MemberId,
    DateTime IssueDate,
    string ValidityYear,
    string Status,
    string VerificationStatus,
    DateTime? VerifiedAt,
    string VerifiedBy,
    string ProfilePhotoPath,
    DateTime? ExpiresAt = null,
    bool IsApproved = false) : IMemberIdView
{
    public string Posting { get; set; } = "MEMBER";
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}
