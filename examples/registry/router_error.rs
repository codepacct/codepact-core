use soroban_sdk::contracterror;

/// Errors returned by the example router contract.
///
/// This enum uses the 300-399 block reserved for routing operations.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RouterError {
    RouteNotFound = 300,
    UnsupportedRoute = 301,
    RouterPaused = 302,
}
