# Rules Reference

## `empty-enum`

**Severity:** warning

A `#[contracterror]` enum with no variants cannot represent a failure. Add an error variant or remove the empty enum. Suppress this warning by adding `empty-enum` to the configuration’s `ignore` array.

```rust
#[contracterror]
pub enum EmptyError {} // WARNING: no variants
```

## `attribute-misplaced`

**Severity:** error

`#[contracterror]` only applies to an enum. When it is attached to a recognizable non-enum item, the finding reports its kind and attribute line; move the attribute to an error enum or remove it.

```rust
#[contracterror]
pub struct NotAnError; // ERROR: attribute belongs on an enum
```

## `code-out-of-range`

**Severity:** error

Soroban error codes cross the host boundary as `u32`. A discriminant below `0` or above `4294967295` cannot be returned by the host and is reported with its variant, value, and line.

```rust
#[contracterror]
pub enum TokenError {
    TooLarge = 4294967296, // ERROR: outside the u32 range
}
```

## `duplicate-code`

**Severity:** error

Two variants in the same enum have the same error code.

```rust
#[contracterror]
pub enum TokenError {
    AlreadyInitialized = 100,
    NotInitialized = 100, // ERROR: duplicate code 100
}
```

## `duplicate-ignore`

**Severity:** advice

Two variants in the same enum are both in the ignore list.

```rust
#[contracterror]
pub enum TokenError {
    Legacy1 = 100, // ignored
    Legacy2 = 200, // ignored — advice: both ignored
}
```

## `gapless-allocation`

**Severity:** warning

Error codes in a range are not allocated contiguously.

```rust
#[contracterror]
pub enum TokenError {
    A = 100,
    B = 102, // WARNING: gap at 101
}
```

## `range-violation`

**Severity:** error

An error code falls outside the configured range for its enum.

```rust
// .codepact.config.json: { "ranges": { "TokenError": { "min": 100, "max": 199 } } }

#[contracterror]
pub enum TokenError {
    OutOfRange = 300, // ERROR: 300 not in [100, 199]
}
```

## `unresolved-expression`

**Severity:** error

The discriminant expression cannot be statically evaluated.

```rust
#[contracterror]
pub enum TokenError {
    Dynamic = compute_value(), // ERROR: cannot resolve
}
```

## `invalid-range-key`

**Severity:** error

A range key in the configuration is not a valid Rust identifier.

```json
{
  "ranges": {
    "Token Error": { "min": 100, "max": 199 }
  }
}
```

## `malformed-attribute`

**Severity:** error

The `#[contracterror]` attribute is malformed.

```rust
#[contracterror(] // ERROR: unclosed parenthesis
pub enum TokenError {
    A = 100,
}
```
