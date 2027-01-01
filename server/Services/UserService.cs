using MongoDB.Driver;
using MongoDB.Bson;
using Microsoft.Extensions.Options;
using System.Text.RegularExpressions;
using WeldingThozhilalarSangam.Api.DTOs;
using WeldingThozhilalarSangam.Api.Data;
using WeldingThozhilalarSangam.Api.Models;

namespace WeldingThozhilalarSangam.Api.Services;

public sealed class UserService
{
    private readonly MongoContext _context;
    private readonly MembershipSettings _membership;

    public UserService(MongoContext context, IOptions<MembershipSettings>? membership = null)
    {
        _context = context;
        _membership = membership?.Value ?? new MembershipSettings();
    }

    public async Task<UserRegistration> CreateAsync(UserRegistration user, string? approvedPosting = null)
    {
        user.PhoneNumber = MobileNumber.Normalize(user.PhoneNumber);
        user.CanonicalMobile = user.PhoneNumber;
        if (await PhoneNumberExistsAsync(user.PhoneNumber)) throw new DuplicateMobileException();
        user.District = user.District.Trim();
        user.CreatedAt = DateTime.UtcNow;
        if (!DistrictMemberCode.TryGet(user.District, out var districtCode))
            throw new ArgumentException("Unsupported district for member ID issuance.");
        user.PaymentStatus = string.IsNullOrWhiteSpace(user.PaymentStatus) ? "Not Required" : user.PaymentStatus;
        user.Status = string.IsNullOrWhiteSpace(user.Status) ? "Active Member" : user.Status;
        user.VerificationStatus = "Pending";
        user.Posting = approvedPosting ?? PostingPolicy.Default;
        user.VerifiedAt = null;
        user.VerifiedBy = string.Empty;
        user.ApprovedAt = null;
        user.ConsentAcceptedAt = user.ConsentAccepted ? DateTime.UtcNow : user.ConsentAcceptedAt;
        user.ConsentPolicyVersion = user.ConsentAccepted ? "2026-11-13" : null;
        user.CardExpiresAt = CardValidity.Expiry(user.CreatedAt);
        user.IdSchemeVersion = 2;
        for (var attempt = 0; attempt < 20; attempt++)
        {
            try
            {
                var sequence = await _context.MemberSequences.FindOneAndUpdateAsync(
                    s => s.DistrictCode == districtCode,
                    Builders<MemberSequence>.Update.Inc(s => s.Value, 1),
                    new FindOneAndUpdateOptions<MemberSequence> { IsUpsert = true, ReturnDocument = ReturnDocument.After });
                user.MemberId = $"WTS-{districtCode}-{sequence.Value:D4}";
                if (await _context.Users.Find(u => u.MemberId == user.MemberId).AnyAsync()) continue;
                if (user.RegistrationSource == "Admin Assisted" && user.EditHistory.Count == 0)
                    user.EditHistory.Add(new MemberEditAudit {
                        AdminId = user.RegisteredByAdminId, MemberId = user.MemberId, Timestamp = user.CreatedAt,
                        Changes = new Dictionary<string, MemberEditChange> {
                            ["RegistrationSource"] = new() { NewValue = user.RegistrationSource },
                            ["ConsentAcknowledged"] = new() { NewValue = user.ConsentAccepted ? "Yes" : "No" },
                            ["MobileVerificationMethod"] = new() { NewValue = user.MobileVerificationMethod },
                            ["MobileVerificationReason"] = new() { NewValue = user.MobileVerificationReason }
                        }
                    });
                else if (user.RegistrationSource == "Admin Assisted")
                    user.EditHistory[0].MemberId = user.MemberId;
                await _context.Users.InsertOneAsync(user);
                return user;
            }
            catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
            {
                if (await PhoneNumberExistsAsync(user.PhoneNumber)) throw new DuplicateMobileException();
                // An upsert race or an already-issued number consumes this sequence value; retry.
            }
            catch (MongoCommandException ex) when (ex.Code == 11000)
            {
                if (await PhoneNumberExistsAsync(user.PhoneNumber)) throw new DuplicateMobileException();
                // Concurrent first upserts can race on the sequence document's _id.
            }
        }
        throw new InvalidOperationException("Unable to issue a unique member ID. Retry registration.");
    }

    public async Task<IReadOnlyList<UserListItemDto>> GetUsersAsync(string? district)
    {
        var filter = string.IsNullOrWhiteSpace(district)
            ? Builders<UserRegistration>.Filter.Empty
            : Builders<UserRegistration>.Filter.Eq(u => u.District, district.Trim());

        var users = await _context.Users.Find(filter).SortByDescending(u => u.CreatedAt)
            .Project(u => new { u.Id, u.Name, u.Username, u.PhoneNumber, u.District, u.MemberId,
                u.CreatedAt, u.Posting, u.ApprovedAt, u.VerificationStatus }).ToListAsync();

        var views = users.Select(u => new UserListItemDto(
            u.Id ?? string.Empty,
            u.Name,
            u.Username,
            u.PhoneNumber,
            u.District,
            u.MemberId,
            u.CreatedAt,
            u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Ready" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending")
        { Posting = PostingPolicy.Display(u.Posting), ApprovalStatus =
            u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Approved" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending" }).ToList();
        return await PresentManyAsync(views);
    }

    public async Task<(IReadOnlyList<UserListItemDto> Items, long Total)> GetUsersPageAsync(string? district, int page)
    {
        if (page is < 1 or > 10000) throw new ArgumentException("Invalid page.");
        var filter = string.IsNullOrWhiteSpace(district)
            ? Builders<UserRegistration>.Filter.Empty
            : Builders<UserRegistration>.Filter.Eq(u => u.District, district.Trim());
        var total = await _context.Users.CountDocumentsAsync(filter);
        var users = await _context.Users.Find(filter).SortByDescending(u => u.CreatedAt)
            .Skip((page - 1) * 50).Limit(50)
            .Project(u => new { u.Id, u.Name, u.Username, u.PhoneNumber, u.District, u.MemberId,
                u.CreatedAt, u.Posting, u.ApprovedAt, u.VerificationStatus }).ToListAsync();
        var views = users.Select(u => new UserListItemDto(u.Id ?? string.Empty, u.Name, u.Username,
            u.PhoneNumber, u.District, u.MemberId, u.CreatedAt,
            u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Ready" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending")
        {
            Posting = PostingPolicy.Display(u.Posting),
            ApprovalStatus = u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Approved" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending"
        }).ToList();
        return (await PresentManyAsync(views), total);
    }

    public async Task<(IReadOnlyList<UserListItemDto> Items, long Total)> SearchUsersAsync(string query, int page)
    {
        var term = query.Trim();
        if (term.Length is < 2 or > 80 || page is < 1 or > 10000)
            throw new ArgumentException("Search must have 2–80 characters and a valid page.");
        var f = Builders<UserRegistration>.Filter;
        var digits = term.StartsWith("+91", StringComparison.Ordinal) ? term[3..] :
            term.Length == 12 && term.StartsWith("91", StringComparison.Ordinal) ? term[2..] : term;
        if (digits.Length < 2) throw new ArgumentException("Enter at least two mobile digits.");
        FilterDefinition<UserRegistration> filter;
        if (digits.All(char.IsAsciiDigit))
        {
            var mobile = new BsonRegularExpression(Regex.Escape(digits));
            filter = f.Regex(u => u.CanonicalMobile, mobile) | f.Regex(u => u.PhoneNumber, mobile) |
                f.Regex(u => u.MemberId, mobile);
        }
        else
        {
            var expression = new BsonRegularExpression(Regex.Escape(term), "i");
            filter = f.Regex(u => u.Name, expression) | f.Regex(u => u.MemberId, expression) |
                f.Regex(u => u.District, expression);
        }
        var total = await _context.Users.CountDocumentsAsync(filter);
        var users = await _context.Users.Find(filter).SortByDescending(u => u.CreatedAt)
            .Skip((page - 1) * 20).Limit(20)
            .Project(u => new { u.Id, u.Name, u.Username, u.PhoneNumber, u.District, u.MemberId,
                u.CreatedAt, u.Posting, u.ApprovedAt, u.VerificationStatus, u.ProfilePhotoPath }).ToListAsync();
        var views = users.Select(u => new UserListItemDto(u.Id ?? "", u.Name, u.Username,
            u.PhoneNumber, u.District, u.MemberId, u.CreatedAt,
            u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Ready" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending")
        { Posting = PostingPolicy.Display(u.Posting), ApprovalStatus =
            u.ApprovedAt.HasValue || u.VerificationStatus == "Verified" ? "Approved" :
                u.VerificationStatus is "Rejected" or "Correction requested" ? u.VerificationStatus : "Pending",
            ProfilePhotoPath = u.ProfilePhotoPath }).ToList();
        return (await PresentManyAsync(views), total);
    }

    public async Task<IReadOnlyList<ApprovedCardReference>> GetApprovedCardReferencesAsync(string district)
    {
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.District, district) &
            (Builders<UserRegistration>.Filter.Ne(u => u.ApprovedAt, null) |
             Builders<UserRegistration>.Filter.Eq(u => u.VerificationStatus, "Verified")) &
            Builders<UserRegistration>.Filter.Nin(u => u.VerificationStatus, ["Pending", "Rejected", "Correction requested"]) &
            Builders<UserRegistration>.Filter.Ne(u => u.MemberId, "");
        var references = await _context.Users.Find(filter).SortBy(u => u.MemberId)
            .Project(u => new { u.Id, u.MemberId }).ToListAsync();
        return references.Select(u => new ApprovedCardReference(u.Id ?? string.Empty, u.MemberId)).ToList();
    }

    public async Task<IReadOnlyList<ApprovedCardOption>> GetApprovedCardOptionsAsync(string district)
    {
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.District, district) &
            (Builders<UserRegistration>.Filter.Ne(u => u.ApprovedAt, null) |
             Builders<UserRegistration>.Filter.Eq(u => u.VerificationStatus, "Verified")) &
            Builders<UserRegistration>.Filter.Nin(u => u.VerificationStatus, ["Pending", "Rejected", "Correction requested"]) &
            Builders<UserRegistration>.Filter.Ne(u => u.MemberId, "");
        var users = await _context.Users.Find(filter).SortBy(u => u.MemberId)
            .Project(u => new { u.Id, u.MemberId, u.Name }).ToListAsync();
        return await PresentManyAsync(users.Select(u => new ApprovedCardOption(u.Id ?? string.Empty, u.MemberId, u.Name)).ToList());
    }

    public async Task<UserRegistration?> GetByIdAsync(string id)
    {
        return await _context.Users.Find(u => u.Id == id).FirstOrDefaultAsync();
    }

    public async Task<UserRegistration?> GetByPhoneNumberAsync(string phoneNumber)
    {
        var matches = await _context.Users.Find(PhoneFilter(phoneNumber)).Limit(2).ToListAsync();
        if (matches.Count > 1) throw new AmbiguousMobileException();
        return matches.SingleOrDefault();
    }

    public async Task<UserRegistration?> GetByMemberIdAsync(string memberId)
    {
        var normalizedMemberId = memberId.Trim();
        var exact = await _context.Users.Find(u => u.MemberId == normalizedMemberId).Limit(2).ToListAsync();
        if (exact.Count > 1) throw new AmbiguousMemberIdException();
        if (exact.Count == 1) return exact[0]; // Old printed IDs always take precedence.
        if (!MemberIdFormat.TryParseDisplay(normalizedMemberId, _membership.OrganizationRegistrationNumber, out var suffix)) return null;
        var identities = await _context.Users.Find(SuffixFilter(suffix)).Project(u => new { u.Id, u.MemberId }).ToListAsync();
        var candidates = identities.Where(candidate => MemberIdFormat.TryGetSuffix(candidate.MemberId, out _) &&
            MemberIdFormat.Display(candidate.MemberId, _membership.OrganizationRegistrationNumber) == normalizedMemberId).Take(2).ToArray();
        if (candidates.Length > 1) throw new AmbiguousMemberIdException();
        return candidates.SingleOrDefault() is { } identity ? await GetByIdAsync(identity.Id!) : null;
    }

    public async Task<T> PresentAsync<T>(T view) where T : IMemberIdView
    {
        await PresentManyAsync(new[] { view });
        return view;
    }

    public async Task<IReadOnlyList<T>> PresentManyAsync<T>(IReadOnlyList<T> views) where T : IMemberIdView
    {
        var number = _membership.OrganizationRegistrationNumber;
        foreach (var view in views) { view.DisplayMemberId = view.MemberId; view.MemberIdDisplayWarning = null; }
        if (string.IsNullOrWhiteSpace(number)) return views;
        var suffixes = views.Where(v => !DistrictMemberCode.All.Values.Any(code => v.MemberId.StartsWith($"WTS-{code}-", StringComparison.Ordinal)))
            .Select(v => MemberIdFormat.TryGetSuffix(v.MemberId, out var suffix) ? suffix : null)
            .OfType<string>().Distinct(StringComparer.Ordinal).ToArray();
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        if (suffixes.Length > 0)
        {
            // Global identity projection also catches collisions across district-filtered lists.
            // Never load passwords/documents for display formatting or persist the derived value.
            var filter = Builders<UserRegistration>.Filter.Or(suffixes.Select(SuffixFilter));
            var ids = await _context.Users.Find(filter).Project(u => u.MemberId).ToListAsync();
            foreach (var id in ids)
                if (MemberIdFormat.TryGetSuffix(id, out var suffix)) counts[suffix] = counts.GetValueOrDefault(suffix) + 1;
        }
        foreach (var view in views)
        {
            if (string.IsNullOrWhiteSpace(view.MemberId)) continue;
            if (DistrictMemberCode.All.Values.Any(code => view.MemberId.StartsWith($"WTS-{code}-", StringComparison.Ordinal))) continue;
            if (!MemberIdFormat.TryGetSuffix(view.MemberId, out var suffix))
                view.MemberIdDisplayWarning = "Stored Member ID needs review before an official display ID can be derived.";
            else if (counts.GetValueOrDefault(suffix) != 1)
                view.MemberIdDisplayWarning = "Display ID is ambiguous. The original Member ID is retained; contact the Sangam for review.";
            else view.DisplayMemberId = MemberIdFormat.Display(view.MemberId, number);
        }
        return views;
    }

    private static FilterDefinition<UserRegistration> SuffixFilter(string suffix) =>
        Builders<UserRegistration>.Filter.Regex(u => u.MemberId, new BsonRegularExpression($"^WTS-.+-{Regex.Escape(suffix)}$"));

    public async Task<bool> UpdatePasswordHashAsync(string userId, string passwordHash)
    {
        var result = await _context.Users.UpdateOneAsync(
            u => u.Id == userId,
            Builders<UserRegistration>.Update.Set(u => u.PasswordHash, passwordHash));

        return result.MatchedCount > 0;
    }

    public async Task<UserRegistration?> EditMemberAsync(string id, EditMemberRequest request, string adminId)
    {
        var current = await GetByIdAsync(id);
        if (current is null) return null;
        var phone = MobileNumber.Normalize(request.PhoneNumber);
        if (phone != current.CanonicalMobile && await PhoneNumberExistsAsync(phone)) throw new DuplicateMobileException();

        var changes = new Dictionary<string, MemberEditChange>();
        void Changed(string field, string before, string after)
        {
            if (before != after) changes[field] = new MemberEditChange { OldValue = before, NewValue = after };
        }
        Changed(nameof(current.Name), current.Name, request.Name.Trim());
        Changed(nameof(current.PhoneNumber), current.PhoneNumber, phone);
        var username = current.Username == current.PhoneNumber ? phone : current.Username;
        Changed(nameof(current.Username), current.Username, username);
        var location = request.Location?.Trim() ?? string.Empty;
        Changed(nameof(current.Location), current.Location, location);
        var posting = request.Posting is null ? PostingPolicy.Display(current.Posting) : request.Posting.Trim();
        Changed(nameof(current.Posting), PostingPolicy.Display(current.Posting), posting);
        Changed(nameof(current.DateOfBirth), current.DateOfBirth.ToString("O"), request.DateOfBirth.ToString("O"));
        Changed(nameof(current.BloodGroup), current.BloodGroup, request.BloodGroup.Trim());
        Changed(nameof(current.FatherName), current.FatherName, request.FatherName.Trim());
        Changed(nameof(current.PermanentAddress), current.PermanentAddress, request.PermanentAddress.Trim());
        Changed(nameof(current.Pincode), current.Pincode, request.Pincode.Trim());
        Changed(nameof(current.District), current.District, request.District.Trim());
        if (changes.Count == 0) return current;

        // Match the prior values so a concurrent edit cannot make the audit inaccurate.
        var postingFilter = Builders<UserRegistration>.Filter.Eq(u => u.Posting, current.Posting);
        if (current.Posting == PostingPolicy.Default)
            postingFilter |= Builders<UserRegistration>.Filter.Exists(u => u.Posting, false);
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.Id, id) &
            Builders<UserRegistration>.Filter.Eq(u => u.Name, current.Name) &
            Builders<UserRegistration>.Filter.Eq(u => u.PhoneNumber, current.PhoneNumber) &
            Builders<UserRegistration>.Filter.Eq(u => u.Location, current.Location) &
            postingFilter &
            Builders<UserRegistration>.Filter.Eq(u => u.DateOfBirth, current.DateOfBirth) &
            Builders<UserRegistration>.Filter.Eq(u => u.BloodGroup, current.BloodGroup) &
            Builders<UserRegistration>.Filter.Eq(u => u.FatherName, current.FatherName) &
            Builders<UserRegistration>.Filter.Eq(u => u.PermanentAddress, current.PermanentAddress) &
            Builders<UserRegistration>.Filter.Eq(u => u.Pincode, current.Pincode) &
            Builders<UserRegistration>.Filter.Eq(u => u.District, current.District);
        var update = Builders<UserRegistration>.Update
            .Set(u => u.Name, request.Name.Trim())
            .Set(u => u.PhoneNumber, phone)
            .Set(u => u.CanonicalMobile, phone)
            .Set(u => u.Username, username)
            .Set(u => u.Location, location)
            .Set(u => u.Posting, posting)
            .Set(u => u.DateOfBirth, request.DateOfBirth)
            .Set(u => u.BloodGroup, request.BloodGroup.Trim())
            .Set(u => u.FatherName, request.FatherName.Trim())
            .Set(u => u.PermanentAddress, request.PermanentAddress.Trim())
            .Set(u => u.Pincode, request.Pincode.Trim())
            .Set(u => u.District, request.District.Trim())
            .Push(u => u.EditHistory, new MemberEditAudit
            {
                AdminId = adminId, MemberId = current.MemberId, Timestamp = DateTime.UtcNow, Changes = changes
            });
        try
        {
            var result = await _context.Users.UpdateOneAsync(filter, update);
            if (result.MatchedCount == 0) throw new MemberEditConflictException();
        }
        catch (MongoWriteException ex) when (ex.WriteError.Category == ServerErrorCategory.DuplicateKey)
        {
            throw new DuplicateMobileException();
        }
        return await GetByIdAsync(id);
    }

    public async Task<UserRegistration?> ReplaceProfilePhotoAsync(string id, string newPath, string adminId)
    {
        var current = await GetByIdAsync(id);
        if (current is null) return null;
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.Id, id) &
            Builders<UserRegistration>.Filter.Eq(u => u.ProfilePhotoPath, current.ProfilePhotoPath);
        var audit = new MemberEditAudit
        {
            AdminId = adminId, MemberId = current.MemberId, Timestamp = DateTime.UtcNow,
            Changes = new Dictionary<string, MemberEditChange> {
                [nameof(UserRegistration.ProfilePhotoPath)] = new() { OldValue = current.ProfilePhotoPath, NewValue = newPath }
            }
        };
        var update = Builders<UserRegistration>.Update.Set(u => u.ProfilePhotoPath, newPath)
            .Set(u => u.ProfilePhotoReviewStatus, "Needs review")
            .Push(u => u.EditHistory, audit);
        var result = await _context.Users.UpdateOneAsync(filter, update);
        if (result.MatchedCount == 0) throw new MemberEditConflictException();
        return await GetByIdAsync(id);
    }

    public async Task<UserRegistration?> ReplaceRequestedDocumentAsync(string id, string kind, string newPath)
    {
        var current = await GetByIdAsync(id);
        if (current is null) return null;
        var oldPath = kind == "aadhaar" ? current.AadhaarPhotoPath : current.ProfilePhotoPath;
        var status = kind == "aadhaar" ? current.AadhaarReviewStatus : current.ProfilePhotoReviewStatus;
        if (status != "Correction requested") throw new InvalidOperationException("No document correction is requested.");
        var update = (kind == "aadhaar"
            ? Builders<UserRegistration>.Update.Set(u => u.AadhaarPhotoPath, newPath).Set(u => u.AadhaarReviewStatus, "Needs review")
            : Builders<UserRegistration>.Update.Set(u => u.ProfilePhotoPath, newPath).Set(u => u.ProfilePhotoReviewStatus, "Needs review"))
            .Set(u => u.DocumentCorrectionRequest, string.Empty)
            .Push(u => u.EditHistory, new MemberEditAudit {
                AdminId = "Member document correction", MemberId = current.MemberId, Timestamp = DateTime.UtcNow,
                Changes = new Dictionary<string, MemberEditChange> {
                    [kind == "aadhaar" ? nameof(UserRegistration.AadhaarPhotoPath) : nameof(UserRegistration.ProfilePhotoPath)] = new() { OldValue = oldPath, NewValue = newPath }
                }
            });
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.Id, id) &
            (kind == "aadhaar" ? Builders<UserRegistration>.Filter.Eq(u => u.AadhaarPhotoPath, oldPath) : Builders<UserRegistration>.Filter.Eq(u => u.ProfilePhotoPath, oldPath));
        var result = await _context.Users.UpdateOneAsync(filter, update);
        if (result.MatchedCount == 0) throw new MemberEditConflictException();
        return await GetByIdAsync(id);
    }

    public async Task<UserRegistration?> SetDocumentReviewAsync(string id, string kind, string status, string correction, string adminId)
    {
        var current = await GetByIdAsync(id);
        if (current is null) return null;
        var field = kind == "aadhaar" ? nameof(UserRegistration.AadhaarReviewStatus) : nameof(UserRegistration.ProfilePhotoReviewStatus);
        var previous = kind == "aadhaar" ? current.AadhaarReviewStatus : current.ProfilePhotoReviewStatus;
        var update = (kind == "aadhaar"
            ? Builders<UserRegistration>.Update.Set(u => u.AadhaarReviewStatus, status)
            : Builders<UserRegistration>.Update.Set(u => u.ProfilePhotoReviewStatus, status))
            .Set(u => u.DocumentCorrectionRequest, correction)
            .Push(u => u.EditHistory, new MemberEditAudit {
                AdminId = adminId, MemberId = current.MemberId, Timestamp = DateTime.UtcNow,
                Changes = new Dictionary<string, MemberEditChange> {
                    [field] = new() { OldValue = previous, NewValue = status },
                    [nameof(UserRegistration.DocumentCorrectionRequest)] = new() { OldValue = current.DocumentCorrectionRequest, NewValue = correction }
                }
            });
        await _context.Users.UpdateOneAsync(u => u.Id == id, update);
        return await GetByIdAsync(id);
    }

    public async Task<IReadOnlyList<PaymentPendingDto>> GetPendingPaymentsAsync()
    {
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.PaymentStatus, "Pending") &
            Builders<UserRegistration>.Filter.Ne(u => u.PaymentSubmittedAt, null);

        var users = await _context.Users.Find(filter).SortByDescending(u => u.PaymentSubmittedAt)
            .Project(u => new { u.Id, u.Name, u.PhoneNumber, u.District, u.CreatedAt, u.PaymentStatus,
                u.PaymentTransactionId, u.PaymentProofUrl, u.PaymentSubmittedAt }).ToListAsync();

        return users.Select(u => new PaymentPendingDto(
            u.Id ?? string.Empty,
            u.Name,
            u.PhoneNumber,
            u.District,
            u.CreatedAt,
            u.PaymentStatus,
            u.PaymentTransactionId,
            u.PaymentProofUrl,
            u.PaymentSubmittedAt)).ToList();
    }

    public async Task<long> CountPendingPaymentsAsync()
    {
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.PaymentStatus, "Pending") &
            Builders<UserRegistration>.Filter.Ne(u => u.PaymentSubmittedAt, null);

        return await _context.Users.CountDocumentsAsync(filter);
    }

    public async Task<bool> SubmitPaymentAsync(string userId, string transactionId, string proofUrl)
    {
        var update = Builders<UserRegistration>.Update
            .Set(u => u.PaymentStatus, "Pending")
            .Set(u => u.PaymentTransactionId, transactionId.Trim())
            .Set(u => u.PaymentProofUrl, proofUrl)
            .Set(u => u.PaymentSubmittedAt, DateTime.UtcNow)
            .Unset(u => u.PaymentVerifiedAt)
            .Set(u => u.PaymentVerifiedBy, string.Empty);

        var result = await _context.Users.UpdateOneAsync(u => u.Id == userId, update);
        return result.MatchedCount > 0;
    }

    public Task<bool> IsUploadReferencedAsync(string reference)
    {
        var filter = Builders<UserRegistration>.Filter;
        return _context.Users.Find(filter.Or(filter.Eq(u => u.AadhaarPhotoPath, reference),
            filter.Eq(u => u.ProfilePhotoPath, reference), filter.Eq(u => u.PaymentProofUrl, reference))).AnyAsync();
    }

    public async Task<UserRegistration?> VerifyPaymentAsync(string userId, string verifiedBy)
    {
        var user = await GetByIdAsync(userId);
        if (user is null)
        {
            return null;
        }

        var update = Builders<UserRegistration>.Update
            .Set(u => u.PaymentStatus, "Verified")
            .Set(u => u.PaymentVerifiedAt, DateTime.UtcNow)
            .Set(u => u.PaymentVerifiedBy, verifiedBy);

        await _context.Users.UpdateOneAsync(u => u.Id == userId, update);
        return await GetByIdAsync(userId);
    }

    public async Task<UserRegistration?> RejectPaymentAsync(string userId, string verifiedBy)
    {
        var user = await GetByIdAsync(userId);
        if (user is null)
        {
            return null;
        }

        var update = Builders<UserRegistration>.Update
            .Set(u => u.PaymentStatus, "Rejected")
            .Set(u => u.PaymentVerifiedAt, DateTime.UtcNow)
            .Set(u => u.PaymentVerifiedBy, verifiedBy);

        await _context.Users.UpdateOneAsync(u => u.Id == userId, update);
        return await GetByIdAsync(userId);
    }

    public async Task<UserRegistration?> GetIdCardUserAsync(string userId)
    {
        return await GetByIdAsync(userId);
    }

    public Task<UserRegistration?> SetApprovalAsync(string userId, bool approved, string actor) =>
        DecideApprovalAsync(userId, approved ? "Approved" : "Pending", actor);

    public async Task<UserRegistration?> DecideApprovalAsync(string userId, string decision, string actor, string note = "")
    {
        var current = await GetByIdAsync(userId);
        if (current is null) return null;
        var before = GetApprovalStatus(current);
        if (before == decision) throw new MemberEditConflictException();
        var now = DateTime.UtcNow;
        var statusFilter = Builders<UserRegistration>.Filter.Eq(u => u.VerificationStatus, current.VerificationStatus);
        if (current.VerificationStatus == "Pending")
            statusFilter |= Builders<UserRegistration>.Filter.Exists(u => u.VerificationStatus, false);
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.Id, userId) &
            Builders<UserRegistration>.Filter.Eq(u => u.ApprovedAt, current.ApprovedAt) &
            statusFilter;
        var update = Builders<UserRegistration>.Update
            .Set(u => u.ApprovedAt, decision == "Approved" ? now : null)
            .Set(u => u.VerificationStatus, decision == "Approved" ? "Verified" : decision)
            .Set(u => u.VerifiedAt, decision == "Approved" ? now : null)
            .Set(u => u.VerifiedBy, decision == "Approved" ? actor : string.Empty)
            .Set(u => u.ApprovalDecidedAt, now)
            .Set(u => u.ApprovalDecidedBy, actor)
            .Set(u => u.DocumentCorrectionRequest, decision == "Correction requested" ? note : string.Empty)
            .Set(u => u.ProfilePhotoReviewStatus, decision == "Correction requested" ? "Correction requested" : current.ProfilePhotoReviewStatus)
            .Set(u => u.AadhaarReviewStatus, decision == "Correction requested" && string.IsNullOrEmpty(current.AadhaarNumberCiphertext) && !string.IsNullOrEmpty(current.AadhaarPhotoPath)
                ? "Correction requested" : current.AadhaarReviewStatus)
            .Push(u => u.EditHistory, new MemberEditAudit {
                AdminId = actor, MemberId = current.MemberId, Timestamp = now,
                Changes = new Dictionary<string, MemberEditChange> {
                    ["ApprovalStatus"] = new() { OldValue = before, NewValue = decision }
                }
            });
        if ((await _context.Users.UpdateOneAsync(filter, update)).MatchedCount == 0) throw new MemberEditConflictException();
        return await GetByIdAsync(userId);
    }

    public async Task<long> CountPendingApprovalsAsync() => await _context.Users.CountDocumentsAsync(
        u => u.ApprovedAt == null && u.VerificationStatus == "Pending");

    public async Task<IReadOnlyList<UserListItemDto>> GetPendingApprovalsAsync()
    {
        var users = await _context.Users.Find(u => u.ApprovedAt == null && u.VerificationStatus == "Pending")
            .SortByDescending(u => u.CreatedAt)
            .Project(u => new { u.Id, u.Name, u.Username, u.PhoneNumber, u.District,
                u.MemberId, u.CreatedAt, u.Posting, u.ProfilePhotoPath }).ToListAsync();
        return await PresentManyAsync(users.Select(u => new UserListItemDto(u.Id ?? "", u.Name, u.Username,
            u.PhoneNumber, u.District, u.MemberId, u.CreatedAt, "Pending") {
                Posting = PostingPolicy.Display(u.Posting), ApprovalStatus = "Pending", ProfilePhotoPath = u.ProfilePhotoPath
            }).ToList());
    }

    public async Task<(IReadOnlyList<UserListItemDto> Items, long Total)> GetPendingApprovalsPageAsync(int page)
    {
        if (page is < 1 or > 10000) throw new ArgumentException("Invalid page.");
        var filter = Builders<UserRegistration>.Filter.Eq(u => u.ApprovedAt, null) &
            Builders<UserRegistration>.Filter.Eq(u => u.VerificationStatus, "Pending");
        var total = await _context.Users.CountDocumentsAsync(filter);
        var users = await _context.Users.Find(filter).SortByDescending(u => u.CreatedAt)
            .Skip((page - 1) * 50).Limit(50)
            .Project(u => new { u.Id, u.Name, u.Username, u.PhoneNumber, u.District,
                u.MemberId, u.CreatedAt, u.Posting, u.ProfilePhotoPath }).ToListAsync();
        var items = users.Select(u => new UserListItemDto(u.Id ?? string.Empty, u.Name, u.Username,
            u.PhoneNumber, u.District, u.MemberId, u.CreatedAt, "Pending")
        {
            Posting = PostingPolicy.Display(u.Posting), ApprovalStatus = "Pending",
            ProfilePhotoPath = u.ProfilePhotoPath
        }).ToList();
        return (await PresentManyAsync(items), total);
    }

    public async Task<bool> PhoneNumberExistsAsync(string phoneNumber)
    {
        return await _context.Users.Find(PhoneFilter(phoneNumber)).AnyAsync();
    }

    private static FilterDefinition<UserRegistration> PhoneFilter(string phoneNumber)
    {
        var mobile = MobileNumber.Normalize(phoneNumber);
        // Preserve reads of legacy records until the additive canonical-field migration is applied.
        return Builders<UserRegistration>.Filter.Eq(u => u.CanonicalMobile, mobile) |
            Builders<UserRegistration>.Filter.Regex(u => u.PhoneNumber,
                new BsonRegularExpression($@"^\s*(?:\+?91)?{mobile}\s*$"));
    }

    public async Task<long> CountAsync()
    {
        return await _context.Users.CountDocumentsAsync(_ => true);
    }

    public async Task<IReadOnlyList<DistrictCountDto>> CountByDistrictAsync()
    {
        var districts = await _context.Users
            .Find(Builders<UserRegistration>.Filter.Empty)
            .Project(user => user.District)
            .ToListAsync();

        return districts
            .GroupBy(district => district)
            .Select(group => new DistrictCountDto(group.Key, group.LongCount()))
            .OrderByDescending(item => item.Count)
            .ToList();
    }

    public static string GetIdCardStatus(UserRegistration user)
    {
        return IsApproved(user) ? "Ready" : GetApprovalStatus(user);
    }

    public static bool IsApproved(UserRegistration user) => user.ApprovedAt.HasValue || user.VerificationStatus == "Verified";

    public static string GetApprovalStatus(UserRegistration user) => IsApproved(user) ? "Approved" :
        user.VerificationStatus is "Rejected" or "Correction requested" ? user.VerificationStatus : "Pending";
}

public sealed class MemberEditConflictException : Exception
{
    public MemberEditConflictException() : base("This member changed while you were editing. Refresh and try again.") { }
}
