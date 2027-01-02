use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    ContractNotFound = 200,
    UnsupportedPath = 201,
    InvalidInvocation = 202,
}
