namespace PrKanban.Models;

public sealed class BoardWipLimit
{
    public string Key { get; set; } = "";
    public string? ProjectBoardColumnId { get; set; }
    public int? Limit { get; set; }
}
