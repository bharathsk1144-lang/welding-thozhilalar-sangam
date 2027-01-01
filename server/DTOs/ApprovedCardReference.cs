namespace WeldingThozhilalarSangam.Api.DTOs;

public sealed record ApprovedCardReference(string Id, string MemberId);
public sealed record ApprovedCardOption(string Id, string MemberId, string Name) : IMemberIdView
{
    public string DisplayMemberId { get; set; } = MemberId;
    public string? MemberIdDisplayWarning { get; set; }
}
