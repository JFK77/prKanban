using System.Text.Json.Serialization;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using PrKanban.Services;

namespace PrKanban.Models
{
    /// <summary>
    /// Represents a single task/card on the Kanban board
    /// </summary>
    public class Task
    {
        /// <summary>
        /// Unique identifier for task
        /// </summary>
        public string Id { get; set; } = $"task_{Guid.NewGuid()}";

        /// <summary>
        /// Human-readable identifier that is stable across task moves.
        /// </summary>
        public string? TaskNumber { get; set; }

        /// <summary>
        /// Task title (required)
        /// </summary>
        public string Title { get; set; } = string.Empty;

        /// <summary>
        /// Task type (task, subtask, bug, feature, etc.)
        /// </summary>
        public string? TaskType { get; set; }

        /// <summary>
        /// Previous free-text assignee retained for migration review.
        /// </summary>
        [JsonIgnore]
        public string? LegacyOwner { get; set; }

        /// <summary>Assigned system user; null means not assigned.</summary>
        public string? AssigneeId { get; set; }

        /// <summary>Display name of the assigned user; assignment does not grant access.</summary>
        [NotMapped]
        public string? Owner => Assignee is null ? null :
            string.IsNullOrWhiteSpace(Assignee.FullName) ? Assignee.Id : Assignee.FullName;

        [JsonIgnore]
        public ApplicationUser? Assignee { get; set; }

        /// <summary>
        /// Customer or project associated with task
        /// </summary>
        public string? Customer { get; set; }

        [JsonIgnore]
        public TaskDeliverable? DeliverableAssignment { get; set; }

        [JsonIgnore]
        public ProjectBoardTaskPosition? ProjectBoardPosition { get; set; }

        [NotMapped]
        public string? DeliverableId => DeliverableAssignment?.DeliverableId;

        [NotMapped]
        public string? ProjectId => DeliverableAssignment?.Deliverable?.ProjectId;

        [NotMapped]
        public string? ProjectBoardColumnId => ProjectBoardPosition?.ProjectBoardColumnId;

        [NotMapped]
        public double? ProjectBoardSortOrder => ProjectBoardPosition?.SortOrder;

        [NotMapped]
        public string? DeliverableName => DeliverableAssignment?.Deliverable?.Name;

        [NotMapped]
        public string? ProjectName => DeliverableAssignment?.Deliverable?.Project?.Name;

        [NotMapped]
        public string? CustomerName => DeliverableAssignment?.Deliverable?.Project?.Customer?.Name;

        [NotMapped]
        public int? HierarchyOrder => DeliverableAssignment?.SortOrder;

        /// <summary>
        /// Detailed task description
        /// </summary>
        [JsonConverter(typeof(TaskDescriptionJsonConverter))]
        public string? Description { get; set; }

        /// <summary>
        /// Tags as JSON array ["tag1", "tag2"]
        /// </summary>
        [JsonIgnore]
        public string? TagsJson { get; set; }

        [JsonIgnore]
        public string? ChecklistsJson { get; set; }

        [NotMapped]
        [JsonPropertyName("checklists")]
        public List<TaskChecklist> Checklists
        {
            get => string.IsNullOrEmpty(ChecklistsJson)
                ? new List<TaskChecklist>()
                : System.Text.Json.JsonSerializer.Deserialize<List<TaskChecklist>>(ChecklistsJson) ?? new List<TaskChecklist>();
            set => ChecklistsJson = System.Text.Json.JsonSerializer.Serialize(value ?? new List<TaskChecklist>());
        }

        /// <summary>
        /// Column ID/name (e.g., "todo", "in-progress", "done")
        /// </summary>
        public string ColumnName { get; set; } = "todo";

        /// <summary>
        /// Sub-column ID/name within column (nullable)
        /// </summary>
        public string? SubColumnName { get; set; }

        /// <summary>Recorded master-board positions, including the initial position.</summary>
        public List<TaskStatusEvent> StatusHistory { get; set; } = new();

        /// <summary>
        /// Saved position within the column and sub-column
        /// </summary>
        [NotMapped]
        public double? Order => Ordering?.Value;

        [JsonIgnore]
        public virtual TaskOrder? Ordering { get; set; }

        /// <summary>
        /// Estimated hours for this task (optional)
        /// </summary>
        public double? EstimatedHours { get; set; }

        /// <summary>
        /// Time budget in hours according to the order/contract (optional)
        /// </summary>
        public double? BudgetHours { get; set; }

        /// <summary>Optional billing type for the task.</summary>
        [MaxLength(32)]
        public string? BillingType { get; set; }

        /// <summary>
        /// Whether task is archived (soft delete)
        /// </summary>
        public bool IsArchived { get; set; } = false;

        /// <summary>
        /// User ID of the account that created this task (foreign key).
        /// </summary>
        public string UserId { get; set; } = string.Empty;

        /// <summary>Display name of the account that created this task.</summary>
        [NotMapped]
        public string? CreatedBy => User is null ? null :
            string.IsNullOrWhiteSpace(User.FullName) ? User.UserName : User.FullName;

        /// <summary>
        /// UTC timestamp when task was created
        /// </summary>
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        /// <summary>
        /// UTC timestamp when task was last modified
        /// </summary>
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

        // Navigation properties
        /// <summary>
        /// Reference to the User who owns this task
        /// </summary>
        [JsonIgnore]
        public virtual ApplicationUser? User { get; set; }

        /// <summary>
        /// Time entries logged against this task
        /// </summary>
        public virtual ICollection<TimeEntry> TimeEntries { get; set; } = new List<TimeEntry>();

        // Non-mapped property for tags array
        /// <summary>
        /// Tags as string array (for API serialization)
        /// </summary>
        [JsonPropertyName("tags")]
        public string[] Tags
        {
            get
            {
                if (string.IsNullOrEmpty(TagsJson))
                    return Array.Empty<string>();
                try
                {
                    return System.Text.Json.JsonSerializer.Deserialize<string[]>(TagsJson) ?? Array.Empty<string>();
                }
                catch
                {
                    return Array.Empty<string>();
                }
            }
            set
            {
                TagsJson = System.Text.Json.JsonSerializer.Serialize(value ?? Array.Empty<string>());
            }
        }
    }

    public sealed class TaskChecklist
    {
        public string Id { get; set; } = Guid.NewGuid().ToString("N");
        public string Title { get; set; } = "Checklist";
        public List<TaskChecklistItem> Items { get; set; } = new();
    }

    public sealed class TaskChecklistItem
    {
        public string Id { get; set; } = Guid.NewGuid().ToString("N");
        public string Text { get; set; } = string.Empty;
        public bool IsCompleted { get; set; }
    }
}
