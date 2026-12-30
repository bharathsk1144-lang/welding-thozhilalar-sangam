using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using System.Security.Claims;
using System.Collections.Concurrent;
using WeldingThozhilalarSangam.Api.DTOs;
using WeldingThozhilalarSangam.Api.Models;
using WeldingThozhilalarSangam.Api.Services;

namespace WeldingThozhilalarSangam.Api.Controllers;

[ApiController]
[Route("api/users")]
public sealed class UsersController : ControllerBase
{
    private static readonly ConcurrentDictionary<string, LoginAttempt> LoginAttempts = new();
    private static readonly TimeSpan LoginLockoutWindow = TimeSpan.FromMinutes(5);
    private const int MaxLoginAttempts = 5;
    private readonly IWebHostEnvironment _environment;
    private readonly IPrivateUploadStorage _uploads;
    private readonly ILogger<UsersController> _logger;
    private readonly OtpService _otpService;
    private readonly bool _registrationOtpEnabled;
    private readonly DistrictService _districtService;
    private readonly UserService _userService;
    private readonly UserSessionService _sessions;
    private readonly AadhaarNumberService _aadhaarNumbers;
    private readonly PasswordHasher<UserRegistration> _passwordHasher = new();

    public UsersController(
        IWebHostEnvironment environment,
        OtpService otpService,
        DistrictService districtService,
        UserService userService,
        UserSessionService sessions,
        IPrivateUploadStorage uploads,
        ILogger<UsersController> logger,
        AadhaarNumberService aadhaarNumbers,
        IConfiguration configuration)
    {
        _environment = environment;
        _uploads = uploads;
        _logger = logger;
        _otpService = otpService;
        _registrationOtpEnabled = configuration.GetValue("Authentication:OtpEnabled", true);
        _districtService = districtService;
        _userService = userService;
        _sessions = sessions;
        _aadhaarNumbers = aadhaarNumbers;
    }

    [HttpPost("register")]
    [EnableRateLimiting("auth")]
    [RequestSizeLimit(12 * 1024 * 1024)]
    public Task<IActionResult> Register([FromForm] RegisterUserRequest request) => RegisterCore(request, assisted: false);

    [Authorize(Roles = "Admin")]
    [HttpPost("admin-assisted-register")]
    [EnableRateLimiting("auth")]
    [RequestSizeLimit(12 * 1024 * 1024)]
    public Task<IActionResult> RegisterAssisted([FromForm] RegisterUserRequest request) => RegisterCore(request, assisted: true);

    private async Task<IActionResult> RegisterCore(RegisterUserRequest request, bool assisted)
    {
        var method = request.AssistedVerificationMethod?.Trim() ?? string.Empty;
        var reason = request.AssistedVerificationReason?.Trim() ?? string.Empty;
        var gender = request.Gender?.Trim() ?? string.Empty;
        var occupation = request.Occupation?.Trim() ?? string.Empty;
        var adminId = assisted ? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue(ClaimTypes.Name) ?? string.Empty : string.Empty;
        if (assisted && (string.IsNullOrWhiteSpace(adminId) || !PostingPolicy.TryNormalize(request.Posting, out _) ||
            method is not ("SMS OTP" or "Admin offline")))
            return BadRequest(new { message = "Select a valid posting and assisted verification method." });
        if (assisted && method == "Admin offline" && (reason.Length is < 10 or > 300 || reason.Any(char.IsControl)))
            return BadRequest(new { message = "Record a 10 to 300 character reason for the admin offline verification." });
        if (assisted && ((!string.IsNullOrEmpty(gender) && gender is not ("Female" or "Male" or "Other" or "Prefer not to say")) ||
            occupation.Length > 100 || occupation.Any(char.IsControl)))
            return BadRequest(new { message = "Gender or occupation is invalid." });
        if (!MobileNumber.TryNormalize(request.PhoneNumber, out var phone))
            return BadRequest(new { message = MobileNumber.InvalidMessage });
        request.PhoneNumber = phone;
        // Check before validation, OTP consumption, file writes, or Member ID generation.
        if (await _userService.PhoneNumberExistsAsync(phone))
            return Conflict(new { code = "mobile_already_registered", message = MobileNumber.DuplicateMessage });

        var district = string.IsNullOrWhiteSpace(request.District) ? null : await _districtService.GetByNameAsync(request.District.Trim());
        var validationError = await ValidateRegistrationAsync(request, district, requireWhatsApp: !assisted);
        if (validationError is not null)
        {
            return BadRequest(new { message = validationError });
        }

        var requiresOtp = assisted ? method == "SMS OTP" : _registrationOtpEnabled;
        if (requiresOtp && !_otpService.IsVerificationTokenValid(request.VerificationToken, request.PhoneNumber, registrationName: request.Name))
        {
            return BadRequest(new { code = "otp_expired", message = "OTP verification expired. Request and verify a new code before submitting." });
        }

        string? profilePath = null;
        UserRegistration user;
        try
        {
            profilePath = await _uploads.SaveAsync(request.ProfilePhoto!, "profile", HttpContext.RequestAborted);
            if (requiresOtp && !_otpService.ConsumeVerificationToken(request.VerificationToken, request.PhoneNumber, registrationName: request.Name))
            {
                await TryDeleteAsync(profilePath);
                return BadRequest(new { code = "otp_expired", message = "OTP verification expired. Request and verify a new code before submitting." });
            }

        user = new UserRegistration
        {
            Username = string.IsNullOrWhiteSpace(request.Username) ? request.PhoneNumber.Trim() : request.Username.Trim(),
            PhoneNumber = request.PhoneNumber.Trim(),
            MobileVerified = requiresOtp,
            PasswordHash = HashPassword(request.Password),
            Location = request.Location?.Trim() ?? string.Empty,
            Gender = assisted ? gender : string.Empty,
            Occupation = assisted ? occupation : string.Empty,
            Name = request.Name.Trim(),
            DateOfBirth = request.DateOfBirth,
            BloodGroup = request.BloodGroup.Trim(),
            FatherName = request.FatherName.Trim(),
            PermanentAddress = request.PermanentAddress.Trim(),
            Pincode = request.Pincode.Trim(),
            District = request.District.Trim(),
            AadhaarNumberCiphertext = string.IsNullOrWhiteSpace(request.AadhaarNumber) ? string.Empty : _aadhaarNumbers.Encrypt(request.AadhaarNumber.Trim()),
            ProfilePhotoPath = profilePath,
            ProfilePhotoReviewStatus = "Needs review",
            AadhaarReviewStatus = string.IsNullOrWhiteSpace(request.AadhaarNumber) ? "Not Provided" : "Number provided",
            ConsentAccepted = request.ConsentAccepted,
            RegistrationSource = assisted ? "Admin Assisted" : "Public",
            RegisteredByAdminId = adminId,
            MobileVerificationMethod = assisted ? method : requiresOtp ? "SMS OTP" : "Not verified",
            MobileVerificationReason = assisted && method == "Admin offline" ? reason : string.Empty,
            DistrictWhatsAppFollowUpRequired = !assisted && !DistrictService.HasUsableWhatsAppLink(district?.WhatsAppGroupLink)
        };

            await _userService.CreateAsync(user, assisted ? request.Posting?.Trim() : null);
        }
        catch
        {
            await TryDeleteAsync(profilePath);
            throw;
        }
        if (assisted) return Ok(new { message = "Member added for admin approval.", userId = user.Id,
            memberId = user.MemberId, mobileVerified = user.MobileVerified == true, approvalStatus = "Pending" });
        var session = _sessions.Create(user);

        return Ok(new
        {
            message = "உங்கள் உறுப்பினர் பதிவு தற்போது நிர்வாகக் குழுவின் பரிசீலனையில் உள்ளது.",
            userId = user.Id,
            mobileVerified = user.MobileVerified == true,
            token = session.Token,
            expiresAt = session.ExpiresAt,
            approvalStatus = "Pending"
        });
    }

    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(UserLoginRequest? request)
    {
        if (request is null)
        {
            return BadRequest(new { message = "Request body is required." });
        }

        if (!MobileNumber.TryNormalize(GetPhoneNumber(request.PhoneNumber, request.Phone), out var phoneNumber))
        {
            return BadRequest(new { message = MobileNumber.InvalidMessage });
        }

        if (string.IsNullOrWhiteSpace(request.Password))
        {
            return BadRequest(new { message = "Password is required." });
        }

        if (IsLoginLocked(phoneNumber))
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many login attempts. Please try again after 5 minutes." });
        }

        var user = await _userService.GetByPhoneNumberAsync(phoneNumber);
        if (user is null)
        {
            TrackFailedLogin(phoneNumber);
            return Unauthorized(new { message = "Invalid mobile number or password." });
        }

        if (string.IsNullOrWhiteSpace(user.PasswordHash))
        {
            return BadRequest(new { message = "Password not set for this account. Please use Forgot Password to create a password." });
        }

        var passwordResult = PasswordVerificationResult.Failed;
        try { passwordResult = _passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.Password); }
        catch (FormatException) { /* A malformed legacy hash must never authenticate. */ }
        if (passwordResult == PasswordVerificationResult.Failed)
        {
            TrackFailedLogin(phoneNumber);
            return Unauthorized(new { message = "Invalid mobile number or password." });
        }

        ClearFailedLogin(phoneNumber);

        if (UserService.IsApproved(user) && string.IsNullOrWhiteSpace(user.MemberId))
        {
            user = await _userService.GetIdCardUserAsync(user.Id ?? string.Empty) ?? user;
        }

        var session = _sessions.Create(user);
        return Ok(await _userService.PresentAsync(new UserLoginResponse(
            user.Id ?? string.Empty,
            UserService.IsApproved(user) ? user.MemberId : string.Empty,
            user.Name,
            user.PhoneNumber,
            user.District,
            session.Token,
            session.ExpiresAt) { DistrictContentEditorDistrict = UserService.IsApproved(user) && user.DistrictContentEditorDistrict == user.District
                ? user.DistrictContentEditorDistrict : string.Empty }));
    }

    [HttpPost("forgot-password/send-otp")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> ForgotPasswordSendOtp(ForgotPasswordSendOtpRequest? request, CancellationToken cancellationToken)
    {
        if (request is null)
        {
            return BadRequest(new { message = "Request body is required." });
        }

        if (!MobileNumber.TryNormalize(GetPhoneNumber(request.PhoneNumber, request.Phone), out var phoneNumber))
        {
            return BadRequest(new { message = MobileNumber.InvalidMessage });
        }

        var recoveryUser = await _userService.GetByPhoneNumberAsync(phoneNumber);
        if (recoveryUser is null || recoveryUser.MobileVerified == false)
        {
            return Ok(new { message = "If this mobile number is registered and verified, an OTP has been sent." });
        }

        var otpResult = await _otpService.SendOtpAsync(phoneNumber, _environment.IsDevelopment(), cancellationToken, OtpService.PasswordReset);
        return Ok(new { message = "If this mobile number is registered and verified, an OTP has been sent.", developmentOtp = otpResult.DevelopmentOtp });
    }

    [HttpPost("forgot-password/reset")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> ForgotPasswordReset(ForgotPasswordResetRequest? request)
    {
        if (request is null)
        {
            return BadRequest(new { message = "Request body is required." });
        }

        if (!MobileNumber.TryNormalize(GetPhoneNumber(request.PhoneNumber, request.Phone), out var phoneNumber))
        {
            return BadRequest(new { message = MobileNumber.InvalidMessage });
        }

        if (!IsValidPassword(request.NewPassword))
        {
            return BadRequest(new { message = "Password must be at least 8 characters." });
        }

        var user = await _userService.GetByPhoneNumberAsync(phoneNumber);
        if (user?.MobileVerified == false)
            return BadRequest(new { message = "OTP verification is required before resetting password." });

        if (!_otpService.ConsumeVerificationToken(request.VerificationToken, phoneNumber, OtpService.PasswordReset))
        {
            return BadRequest(new { message = "OTP verification is required before resetting password." });
        }

        if (user is null || string.IsNullOrWhiteSpace(user.Id))
        {
            return NotFound(new { message = "No registration found for this phone number. Please register first." });
        }

        await _userService.UpdatePasswordHashAsync(user.Id, _passwordHasher.HashPassword(user, request.NewPassword));
        ClearFailedLogin(phoneNumber);

        return Ok(new { message = "Password reset successfully. Please login." });
    }

    [Authorize]
    [HttpGet]
    public async Task<IActionResult> GetUsers()
    {
        return Ok(await _userService.GetUsersAsync(null));
    }

    [Authorize]
    [HttpGet("{id}")]
    public async Task<IActionResult> GetUserById(string id)
    {
        var user = await _userService.GetByIdAsync(id);
        if (user is null)
        {
            return NotFound(new { message = "User not found." });
        }

        return Ok(await _userService.PresentAsync(ToDetailsDto(user)));
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("{id}/id-card")]
    public async Task<IActionResult> GetUserIdCard(string id)
    {
        if (!User.IsInRole("Admin") && User.FindFirstValue(ClaimTypes.NameIdentifier) != id) return Forbid();
        var user = await _userService.GetIdCardUserAsync(id);
        if (user is null)
        {
            return NotFound(new { message = "User not found." });
        }
        if (!User.IsInRole("Admin") && !UserService.IsApproved(user))
            return StatusCode(StatusCodes.Status403Forbidden, new { message = $"ID card unavailable: {UserService.GetApprovalStatus(user)}." });

        return Ok(await _userService.PresentAsync(ToIdCardDto(user)));
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("{id}/document-status")]
    public async Task<IActionResult> DocumentStatus(string id)
    {
        if (!User.IsInRole("Admin") && User.FindFirstValue(ClaimTypes.NameIdentifier) != id) return Forbid();
        var member = await _userService.GetByIdAsync(id);
        return member is null ? NotFound() : Ok(new { member.ProfilePhotoReviewStatus, member.AadhaarReviewStatus,
            HasLegacyAadhaarImage = string.IsNullOrEmpty(member.AadhaarNumberCiphertext) && !string.IsNullOrEmpty(member.AadhaarPhotoPath),
            member.DocumentCorrectionRequest, ApprovalStatus = UserService.GetApprovalStatus(member) });
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpPost("{id}/document-correction/{kind}")]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<IActionResult> CorrectDocument(string id, string kind, IFormFile? image)
    {
        if (!User.IsInRole("Admin") && User.FindFirstValue(ClaimTypes.NameIdentifier) != id) return Forbid();
        if (kind is not ("aadhaar" or "profile")) return BadRequest();
        var member = await _userService.GetByIdAsync(id);
        if (member is null) return NotFound();
        if (kind == "aadhaar" && (!string.IsNullOrEmpty(member.AadhaarNumberCiphertext) || string.IsNullOrEmpty(member.AadhaarPhotoPath)))
            return BadRequest(new { message = "Aadhaar image correction is available only for historical image records." });
        if ((kind == "aadhaar" ? member.AadhaarReviewStatus : member.ProfilePhotoReviewStatus) != "Correction requested")
            return BadRequest(new { message = "No correction has been requested for this document." });
        var error = await UploadValidation.ValidateAsync(image, kind == "aadhaar" ? 5 * 1024 * 1024 : 3 * 1024 * 1024, "Document");
        if (error is not null) return BadRequest(new { message = error });
        var (imageError, _) = await ImageSuitability.CheckAsync(image!, kind == "profile", HttpContext.RequestAborted);
        if (imageError is not null) return BadRequest(new { message = imageError });
        var path = await _uploads.SaveAsync(image!, kind, HttpContext.RequestAborted);
        try { await _userService.ReplaceRequestedDocumentAsync(id, kind, path); }
        catch { await _uploads.DeleteAsync(path); throw; }
        return Ok(new { message = "Corrected image received for admin review." });
    }

    [Authorize(Policy = "MemberOrAdmin")]
    [HttpGet("{id}/officer-signatures/{officer}")]
    public async Task<IActionResult> GetOfficerSignature(string id, string officer)
    {
        if (!User.IsInRole("Admin") && User.FindFirstValue(ClaimTypes.NameIdentifier) != id) return Forbid();
        var cardUser = await _userService.GetIdCardUserAsync(id);
        if (cardUser is null) return NotFound();
        if (!User.IsInRole("Admin") && !UserService.IsApproved(cardUser)) return Forbid();
        var filename = officer switch
        {
            "president" => "state-president-signature-blue.png",
            "secretary" => "state-secretary-signature-blue.png",
            "treasurer" => "state-treasurer-signature-blue.png",
            _ => null
        };
        if (filename is null) return NotFound();
        var path = Path.Combine(_environment.ContentRootPath, "Assets", "OfficerSignatures", filename);
        if (!System.IO.File.Exists(path)) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["X-Robots-Tag"] = "noindex, nofollow";
        return File(await System.IO.File.ReadAllBytesAsync(path, HttpContext.RequestAborted), "image/png");
    }

    [HttpGet("verify/{**memberId}")]
    [EnableRateLimiting("public-verification")]
    public async Task<IActionResult> VerifyMember(string memberId)
    {
        if (string.IsNullOrWhiteSpace(memberId))
        {
            return BadRequest(new { message = "Member ID is required." });
        }

        var user = await _userService.GetByMemberIdAsync(memberId);
        // Encoded slash values can remain escaped in ASP.NET route parameters.
        // Prefer the exact legacy value before trying the official-number form.
        if (user is null && memberId.Contains("%2F", StringComparison.OrdinalIgnoreCase))
            user = await _userService.GetByMemberIdAsync(Uri.UnescapeDataString(memberId));
        if (user is null || string.IsNullOrWhiteSpace(user.MemberId) || !UserService.IsApproved(user))
        {
            return NotFound(new { message = "No active member found for this Member ID." });
        }

        var issueDate = user.CreatedAt;
        return Ok(await _userService.PresentAsync(new MemberVerificationDto(
            user.Name,
            user.MemberId,
            user.District,
            GetMemberStatus(user),
            GetVerificationStatus(user),
            $"{(user.CardExpiresAt ?? CardValidity.Expiry(issueDate)):dd MMM yyyy}",
            "Verified Welding Thozhilalar Sangam member.")));
    }

    [Authorize]
    [HttpGet("by-district/{district}")]
    public async Task<IActionResult> GetUsersByDistrict(string district)
    {
        if (string.IsNullOrWhiteSpace(district))
        {
            return BadRequest(new { message = "District is required." });
        }

        return Ok(await _userService.GetUsersAsync(district));
    }

    private async Task<string?> ValidateRegistrationAsync(RegisterUserRequest request, District? district, bool requireWhatsApp = true)
    {
        if (!request.ConsentAccepted)
        {
            return "மேலே உள்ள சங்கத்தின் விதிமுறைகளைப் படித்து ஒப்புக்கொள்ளவும்.";
        }

        if (string.IsNullOrWhiteSpace(request.Name) ||
            string.IsNullOrWhiteSpace(request.PhoneNumber) ||
            string.IsNullOrWhiteSpace(request.Password) ||
            string.IsNullOrWhiteSpace(request.BloodGroup) ||
            string.IsNullOrWhiteSpace(request.FatherName) ||
            string.IsNullOrWhiteSpace(request.PermanentAddress) ||
            string.IsNullOrWhiteSpace(request.District) ||
            string.IsNullOrWhiteSpace(request.Pincode))
        {
            return "Required fields are missing.";
        }

        if (!IsValidPassword(request.Password))
        {
            return "Password must be at least 8 characters.";
        }

        var phoneNumber = request.PhoneNumber.Trim();
        if (phoneNumber.Length != 10 || !phoneNumber.All(char.IsDigit))
        {
            return "Phone number must be 10 digits.";
        }

        var pincode = request.Pincode.Trim();
        if (pincode.Length != 6 || !pincode.All(char.IsDigit))
        {
            return "Pincode must be 6 digits.";
        }

        if (request.DateOfBirth == default || request.DateOfBirth.Date >= DateTime.UtcNow.Date)
        {
            return "A valid date of birth is required.";
        }

        if (district is null)
        {
            return "Selected district is invalid.";
        }

        if (requireWhatsApp)
        {
            if (DistrictService.HasUsableWhatsAppLink(district.WhatsAppGroupLink))
            {
                if (!request.HasJoinedWhatsAppGroup) return "Join your district WhatsApp group and confirm it before submitting.";
            }
            else if (!request.DistrictGroupFollowUpAcknowledged)
            {
                return "District group link is unavailable. Confirm office follow-up after review before submitting.";
            }
        }

        if (!string.IsNullOrWhiteSpace(request.AadhaarNumber) && !AadhaarNumberService.IsValid(request.AadhaarNumber.Trim()))
            return "சரியான 12 இலக்க ஆதார் எண்ணை உள்ளிடவும் / Enter a valid 12-digit Aadhaar number.";

        var profileError = await UploadValidation.ValidateAsync(request.ProfilePhoto, 3 * 1024 * 1024, "Passport Size Photo");
        if (profileError is not null)
        {
            return profileError;
        }
        var (profileImageError, _) = await ImageSuitability.CheckAsync(request.ProfilePhoto!, true, HttpContext.RequestAborted);
        if (profileImageError is not null) return profileImageError;

        return null;
    }

    private string HashPassword(string password)
    {
        return _passwordHasher.HashPassword(new UserRegistration(), password);
    }

    private static bool IsValidPassword(string password)
    {
        return !string.IsNullOrWhiteSpace(password) && password.Length >= 8;
    }

    private static string GetPhoneNumber(string phoneNumber, string phone)
    {
        return string.IsNullOrWhiteSpace(phoneNumber) ? phone.Trim() : phoneNumber.Trim();
    }

    private static bool IsLoginLocked(string phoneNumber)
    {
        if (!LoginAttempts.TryGetValue(phoneNumber, out var attempt))
        {
            return false;
        }

        if (attempt.LockedUntil is null || attempt.LockedUntil <= DateTime.UtcNow)
        {
            if (attempt.LockedUntil <= DateTime.UtcNow)
            {
                LoginAttempts.TryRemove(phoneNumber, out _);
            }

            return false;
        }

        return true;
    }

    private static void TrackFailedLogin(string phoneNumber)
    {
        LoginAttempts.AddOrUpdate(
            phoneNumber,
            _ => new LoginAttempt(1, null),
            (_, current) =>
            {
                var count = current.Count + 1;
                return count >= MaxLoginAttempts
                    ? new LoginAttempt(count, DateTime.UtcNow.Add(LoginLockoutWindow))
                    : new LoginAttempt(count, null);
            });
    }

    private async Task TryDeleteAsync(string? reference)
    {
        if (reference is null) return;
        try { await _uploads.DeleteAsync(reference, CancellationToken.None); }
        catch (Exception ex) { _logger.LogWarning("Registration upload cleanup failed ({ExceptionType}).", ex.GetType().Name); }
    }

    private static void ClearFailedLogin(string phoneNumber)
    {
        LoginAttempts.TryRemove(phoneNumber, out _);
    }

    private static UserDetailsDto ToDetailsDto(UserRegistration user)
    {
        return new UserDetailsDto(
            user.Id ?? string.Empty,
            user.Username,
            user.PhoneNumber,
            user.Location,
            user.Name,
            user.DateOfBirth,
            user.BloodGroup,
            user.FatherName,
            user.PermanentAddress,
            user.Pincode,
            user.District,
            user.AadhaarPhotoPath,
            user.ProfilePhotoPath,
            user.CreatedAt,
            user.PaymentStatus,
            user.PaymentTransactionId,
            user.PaymentProofUrl,
            user.PaymentSubmittedAt,
            user.PaymentVerifiedAt,
            user.PaymentVerifiedBy,
            user.MemberId,
            UserService.GetIdCardStatus(user),
            GetMemberStatus(user),
            GetVerificationStatus(user),
            user.VerifiedAt,
            string.IsNullOrWhiteSpace(user.VerifiedBy) ? "System" : user.VerifiedBy,
            user.ConsentAccepted,
            user.ConsentAcceptedAt) { Posting = PostingPolicy.Display(user.Posting), ApprovalDecidedAt = user.ApprovalDecidedAt,
                ApprovalDecidedBy = user.ApprovalDecidedBy };
    }

    private static IdCardDto ToIdCardDto(UserRegistration user)
    {
        var issueDate = user.CreatedAt;
        return new IdCardDto(
            user.Id ?? string.Empty,
            user.Name,
            user.FatherName,
            user.DateOfBirth,
            user.BloodGroup,
            user.District,
            user.PhoneNumber,
            user.PermanentAddress,
            user.MemberId,
            issueDate,
            $"{(user.CardExpiresAt ?? CardValidity.Expiry(issueDate)):dd MMM yyyy}",
            GetMemberStatus(user),
            GetVerificationStatus(user),
            user.VerifiedAt,
            string.IsNullOrWhiteSpace(user.VerifiedBy) ? "System" : user.VerifiedBy,
            user.ProfilePhotoPath,
            user.CardExpiresAt ?? CardValidity.Expiry(issueDate),
            UserService.IsApproved(user)) { Posting = PostingPolicy.Display(user.Posting) };
    }

    private static string GetMemberStatus(UserRegistration user)
    {
        return string.IsNullOrWhiteSpace(user.Status) ? "Active Member" : user.Status;
    }

    private static string GetVerificationStatus(UserRegistration user)
    {
        return UserService.IsApproved(user) ? "Verified" : UserService.GetApprovalStatus(user);
    }

    private sealed record LoginAttempt(int Count, DateTime? LockedUntil);
}
