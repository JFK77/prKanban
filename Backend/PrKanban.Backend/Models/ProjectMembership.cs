namespace PrKanban.Models;

public enum ProjectMembershipRole
{
    Gast = 0,
    Member = 1,
    Lead = 2
}

[Flags]
public enum ProjectAreas
{
    None = 0,
    Board = 1,
    TaskDetails = 2,
    Comments = 4,
    Attachments = 8,
    TimeEntries = 16,
    Dashboard = 32
}

public sealed class ProjectMembership
{
    public string UserId { get; set; } = "";
    public string ProjectId { get; set; } = "";
    public ProjectMembershipRole Role { get; set; } = ProjectMembershipRole.Gast;
    public ProjectAreas AllowedAreas { get; set; } = ProjectAreas.None;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
