namespace PrKanban.Models;

public sealed class TaskTypeDefinition
{
    public string ProjectId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Color { get; set; } = "";
    /// <summary>Ordered project board column IDs; backlog is always allowed.</summary>
    public string PathJson { get; set; } = "";
}
