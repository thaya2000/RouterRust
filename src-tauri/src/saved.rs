//! The saved sign-in: kept in Windows Credential Manager, released after a Windows Hello check.
//! The check is made by this app. Credential Manager itself does not ask for it.

use crate::client::{err, Result};
use windows::core::{factory, HSTRING};
use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability};
use windows::Security::Credentials::{PasswordCredential, PasswordVault};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
use windows_future::IAsyncOperation;

pub const RESOURCE: &str = "RouterRust";

pub struct Saved {
    pub address: String,
    pub username: String,
    pub password: String,
}

fn failed(e: windows::core::Error) -> crate::client::Error {
    err("saved", format!("Windows couldn't do that: {}", e.message()))
}

/// Is fingerprint, face or PIN set up on this PC?
pub fn hello_available() -> bool {
    UserConsentVerifier::CheckAvailabilityAsync()
        .and_then(|check| check.join())
        .is_ok_and(|a| a == UserConsentVerifierAvailability::Available)
}

/// Shows the Windows Hello prompt over `window` and returns only if the person passes it.
pub fn verify(window: HWND) -> Result<()> {
    let result = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()
        .and_then(|interop| unsafe {
            interop.RequestVerificationForWindowAsync::<IAsyncOperation<UserConsentVerificationResult>>(window, &HSTRING::from("Sign in to your router"))
        })
        .and_then(|request| request.join())
        .map_err(failed)?;
    if result == UserConsentVerificationResult::Verified {
        Ok(())
    } else {
        Err(err("cancelled", "Windows Hello didn't confirm it was you."))
    }
}

/// Replaces whatever was saved before.
pub fn save(resource: &str, address: &str, username: &str, password: &str) -> Result<()> {
    forget(resource);
    // The vault has one name field; an address never contains a space.
    let name = HSTRING::from(format!("{address} {username}"));
    PasswordCredential::CreatePasswordCredential(&resource.into(), &name, &password.into())
        .and_then(|c| PasswordVault::new()?.Add(&c))
        .map_err(failed)
}

fn entries(resource: &str) -> Vec<PasswordCredential> {
    // Finding nothing is reported as an error.
    PasswordVault::new()
        .and_then(|v| v.FindAllByResource(&resource.into()))
        .map(|list| list.into_iter().collect())
        .unwrap_or_default()
}

pub fn get(resource: &str) -> Option<Saved> {
    let c = entries(resource).into_iter().next()?;
    c.RetrievePassword().ok()?;
    let name = c.UserName().ok()?.to_string();
    let (address, username) = name.split_once(' ')?;
    Some(Saved { address: address.into(), username: username.into(), password: c.Password().ok()?.to_string() })
}

pub fn forget(resource: &str) {
    if let Ok(vault) = PasswordVault::new() {
        for c in entries(resource) {
            let _ = vault.Remove(&c);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_reads_and_forgets() {
        let resource = "RouterRust-selftest";
        save(resource, "127.0.0.1:8088", "admin", "admin-test").unwrap();
        save(resource, "127.0.0.1:8088", "admin user", "admin-test").unwrap();
        let s = get(resource).unwrap();
        assert_eq!((s.address.as_str(), s.username.as_str(), s.password.as_str()), ("127.0.0.1:8088", "admin user", "admin-test"));
        forget(resource);
        assert!(get(resource).is_none());
    }
}
