using System.Text.Json;
using System.Text.Json.Serialization;

namespace PrKanban.Services;

public sealed class TaskDescriptionJsonConverter : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        reader.GetString();

    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) =>
        writer.WriteStringValue(TaskDescriptionSanitizer.Sanitize(value));
}
