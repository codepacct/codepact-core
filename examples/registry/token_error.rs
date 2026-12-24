use soroban_sdk::contracterror;

/// Errors returned by the example token contract.
///
/// This enum uses the 100-199 block reserved for token operations.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TokenError {
    NotInitialized = 100,
    InsufficientBalance = 102,
    InsufficientAllowance = 103,
}
