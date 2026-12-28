using System.Globalization;

namespace Akiwek.Core.Models;

/// <summary>Converts AQW string/number/bool JSON values cleanly into C# primitives.</summary>
public sealed class LooseValue : JsonConverter
{
    public override bool CanConvert(Type objectType) => true;

    public override object? ReadJson(JsonReader reader, Type objectType, object? existingValue, JsonSerializer serializer)
    {
        Type target = Nullable.GetUnderlyingType(objectType) ?? objectType;
        if (reader.TokenType == JsonToken.Null)
            return target.IsValueType ? Activator.CreateInstance(target) : null;

        if (target == typeof(bool))
        {
            if (reader.TokenType == JsonToken.Boolean) return Convert.ToBoolean(reader.Value, CultureInfo.InvariantCulture);
            if (reader.TokenType is JsonToken.Integer or JsonToken.Float) return Convert.ToDouble(reader.Value, CultureInfo.InvariantCulture) != 0;
            string s = Convert.ToString(reader.Value, CultureInfo.InvariantCulture)?.Trim() ?? "";
            if (bool.TryParse(s, out bool b)) return b;
            if (double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out double d)) return d != 0;
            return s.Equals("1", StringComparison.Ordinal) || s.Equals("yes", StringComparison.OrdinalIgnoreCase);
        }
        if (target == typeof(int))
        {
            if (reader.TokenType is JsonToken.Integer or JsonToken.Float) return Convert.ToInt32(Math.Truncate(Convert.ToDouble(reader.Value, CultureInfo.InvariantCulture)));
            string s = Convert.ToString(reader.Value, CultureInfo.InvariantCulture)?.Trim() ?? "";
            return int.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out int n) ? n : (double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out double d) ? (int)d : 0);
        }
        if (target == typeof(long))
        {
            if (reader.TokenType is JsonToken.Integer or JsonToken.Float) return Convert.ToInt64(Math.Truncate(Convert.ToDouble(reader.Value, CultureInfo.InvariantCulture)));
            string s = Convert.ToString(reader.Value, CultureInfo.InvariantCulture)?.Trim() ?? "";
            return long.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out long n) ? n : (double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out double d) ? (long)d : 0L);
        }
        if (target == typeof(float))
        {
            if (reader.TokenType is JsonToken.Integer or JsonToken.Float) return Convert.ToSingle(reader.Value, CultureInfo.InvariantCulture);
            string s = Convert.ToString(reader.Value, CultureInfo.InvariantCulture)?.Trim() ?? "";
            return float.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out float f) ? f : 0f;
        }
        if (target == typeof(double))
        {
            if (reader.TokenType is JsonToken.Integer or JsonToken.Float) return Convert.ToDouble(reader.Value, CultureInfo.InvariantCulture);
            string s = Convert.ToString(reader.Value, CultureInfo.InvariantCulture)?.Trim() ?? "";
            return double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out double d) ? d : 0d;
        }
        return Convert.ToString(reader.Value, CultureInfo.InvariantCulture);
    }

    public override void WriteJson(JsonWriter writer, object? value, JsonSerializer serializer)
        => writer.WriteValue(value);
}

/// <summary>Parses AQW oItems/oReqd/turnin which may be an Array OR an ID-keyed JSON Object.</summary>
public sealed class ItemGroups : JsonConverter<List<ItemBase>?>
{
    public override List<ItemBase>? ReadJson(JsonReader reader, Type objectType, List<ItemBase>? existingValue, bool hasExistingValue, JsonSerializer serializer)
    {
        if (reader.TokenType == JsonToken.Null) return new List<ItemBase>();
        JToken token = JToken.Load(reader);
        List<ItemBase> list = new();
        if (token is JArray arr)
        {
            foreach (JToken el in arr)
            {
                if (el is JObject obj && obj.ToObject<ItemBase>(serializer) is { } item)
                    list.Add(item);
            }
        }
        else if (token is JObject dict)
        {
            foreach (JProperty prop in dict.Properties())
            {
                if (prop.Value is JObject obj && obj.ToObject<ItemBase>(serializer) is { } item)
                {
                    if (item.ID == 0 && int.TryParse(prop.Name, out int parsedId)) item.ID = parsedId;
                    list.Add(item);
                }
                else if (prop.Value.Type is JTokenType.Integer or JTokenType.String && int.TryParse(prop.Name, out int itemId))
                {
                    list.Add(new ItemBase { ID = itemId, Quantity = int.TryParse(prop.Value.ToString(), out int qty) ? qty : 1 });
                }
            }
        }
        return list;
    }

    public override void WriteJson(JsonWriter writer, List<ItemBase>? value, JsonSerializer serializer)
        => serializer.Serialize(writer, value);
}
