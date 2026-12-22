---
name: coding-guideline-dotnet
description: C# / .NET coding guideline. Use whenever writing, editing, refactoring or reviewing C# code (.cs files), including small changes, and especially when declaring a record, DTO, command, event or value object.
---

# .NET coding guideline

A repository's own documented conventions win over this file. Apply these rules to code you write or change; do not convert untouched code unless asked.

## Records: declare properties, not positional parameters

```csharp
// Yes
public record OrderSummary
{
    public decimal Amount { get; init; }
    public int Count { get; init; }
}

var summary = new OrderSummary { Amount = 100m, Count = 2 };

// No
public record OrderSummary(decimal Amount, int Count);
```

When converting a positional record:

- Change every `new X(a, b)` and target-typed `new(a, b)` to an object initializer, and replace any positional deconstruction.
- Move each `<param>` doc comment to a `<summary>` on its property.
- Check that every caller sets every member it needs: an omitted property silently takes its default value instead of failing to compile.
