//! The saved sign-in. The password is encrypted with a key that only comes out after a
//! Windows Hello gesture, then kept in Windows Credential Manager. Other programs can read
//! the stored text, but it is useless without the person passing Hello.

use crate::client::{err, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use windows::core::{w, Array, HSTRING};
use windows::Security::Credentials::{KeyCredential, KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus, PasswordCredential, PasswordVault};
use windows::Security::Cryptography::Core::{CryptographicEngine, HashAlgorithmNames, HashAlgorithmProvider, SymmetricAlgorithmNames, SymmetricKeyAlgorithmProvider};
use windows::Security::Cryptography::CryptographicBuffer;
use windows::Storage::Streams::IBuffer;
use windows::Win32::NetworkManagement::IpHelper::SendARP;
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow};

pub const RESOURCE: &str = "RouterRust";
const CHALLENGE: usize = 32;
const NONCE: usize = 12;
const TAG: usize = 16;

pub struct Saved {
    pub address: String,
    pub username: String,
    /// Hardware address of the router that was signed in to; empty if it couldn't be read.
    pub router: String,
    sealed: Vec<u8>,
}

fn failed(e: windows::core::Error) -> crate::client::Error {
    err("saved", format!("Windows couldn't do that: {}", e.message()))
}

/// Is fingerprint, face or PIN set up on this PC?
pub fn hello_available() -> bool {
    KeyCredentialManager::IsSupportedAsync().and_then(|check| check.join()).unwrap_or(false)
}

/// The network card answering at the router's address, so a saved password isn't
/// handed to a different device that happens to use the same address elsewhere.
pub fn router_mac(base: &str) -> String {
    let host = base.rsplit("//").next().unwrap_or(base);
    let Ok(ip) = host.split([':', '/']).next().unwrap_or("").parse::<std::net::Ipv4Addr>() else {
        return String::new();
    };
    let mut mac = [0u32; 2];
    let mut len = 6u32;
    let code = unsafe { SendARP(u32::from_ne_bytes(ip.octets()), 0, mac.as_mut_ptr().cast(), &mut len) };
    if code != 0 || len != 6 {
        return String::new();
    }
    let bytes: Vec<u8> = mac.iter().flat_map(|m| m.to_ne_bytes()).take(6).collect();
    bytes.iter().map(|b| format!("{b:02X}")).collect()
}

/// The Hello dialog often opens behind a desktop app; bring it forward.
fn surface_hello_dialog() {
    std::thread::spawn(|| {
        for _ in 0..50 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if let Ok(dialog) = unsafe { FindWindowW(w!("Credential Dialog Xaml Host"), None) } {
                let _ = unsafe { SetForegroundWindow(dialog) };
                return;
            }
        }
    });
}

fn hello_key(create: bool) -> Result<KeyCredential> {
    let name = HSTRING::from(RESOURCE);
    let mut found = KeyCredentialManager::OpenAsync(&name).and_then(|o| o.join()).map_err(failed)?;
    if found.Status().map_err(failed)? != KeyCredentialStatus::Success && create {
        surface_hello_dialog();
        found = KeyCredentialManager::RequestCreateAsync(&name, KeyCredentialCreationOption::ReplaceExisting)
            .and_then(|o| o.join())
            .map_err(failed)?;
    }
    if found.Status().map_err(failed)? != KeyCredentialStatus::Success {
        return Err(err("cancelled", "Windows Hello didn't confirm it was you."));
    }
    found.Credential().map_err(failed)
}

/// Shows the Windows Hello prompt and returns a signature that only this person can produce.
fn hello_sign(challenge: &[u8], create: bool) -> Result<Vec<u8>> {
    let key = hello_key(create)?;
    let data = buffer(challenge)?;
    surface_hello_dialog();
    let signed = key.RequestSignAsync(&data).and_then(|o| o.join()).map_err(failed)?;
    if signed.Status().map_err(failed)? != KeyCredentialStatus::Success {
        return Err(err("cancelled", "Windows Hello didn't confirm it was you."));
    }
    signed.Result().and_then(|b| bytes(&b)).map_err(failed)
}

fn buffer(data: &[u8]) -> Result<IBuffer> {
    CryptographicBuffer::CreateFromByteArray(data).map_err(failed)
}

fn bytes(data: &IBuffer) -> windows::core::Result<Vec<u8>> {
    let mut out = Array::<u8>::new();
    CryptographicBuffer::CopyToByteArray(data, &mut out)?;
    Ok(out.to_vec())
}

fn random(length: usize) -> Result<Vec<u8>> {
    CryptographicBuffer::GenerateRandom(length as u32).and_then(|b| bytes(&b)).map_err(failed)
}

fn aes_key(secret: &[u8]) -> windows::core::Result<windows::Security::Cryptography::Core::CryptographicKey> {
    let hash = HashAlgorithmProvider::OpenAlgorithm(&HashAlgorithmNames::Sha256()?)?.HashData(&CryptographicBuffer::CreateFromByteArray(secret)?)?;
    SymmetricKeyAlgorithmProvider::OpenAlgorithm(&SymmetricAlgorithmNames::AesGcm()?)?.CreateSymmetricKey(&hash)
}

/// challenge, nonce, tag, then the AES-GCM ciphertext. `context` can't be changed afterwards.
fn seal(secret: &[u8], challenge: &[u8], password: &str, context: &str) -> Result<Vec<u8>> {
    let nonce = random(NONCE)?;
    let (data, aad, iv) = (buffer(password.as_bytes())?, buffer(context.as_bytes())?, buffer(&nonce)?);
    let out = aes_key(secret).and_then(|key| CryptographicEngine::EncryptAndAuthenticate(&key, &data, &iv, &aad)).map_err(failed)?;
    let tag = out.AuthenticationTag().and_then(|b| bytes(&b)).map_err(failed)?;
    let text = out.EncryptedData().and_then(|b| bytes(&b)).map_err(failed)?;
    Ok([challenge, &nonce, &tag, &text].concat())
}

fn open(secret: &[u8], sealed: &[u8], context: &str) -> Result<String> {
    let broken = || err("saved", "The saved sign-in can't be read. Type your password once to save it again.");
    if sealed.len() <= CHALLENGE + NONCE + TAG {
        return Err(broken());
    }
    let (nonce, rest) = sealed[CHALLENGE..].split_at(NONCE);
    let (tag, text) = rest.split_at(TAG);
    let (data, iv, tag, aad) = (buffer(text)?, buffer(nonce)?, buffer(tag)?, buffer(context.as_bytes())?);
    let plain = aes_key(secret)
        .and_then(|key| CryptographicEngine::DecryptAndAuthenticate(&key, &data, &iv, &tag, &aad))
        .and_then(|b| bytes(&b))
        .map_err(|_| broken())?;
    String::from_utf8(plain).map_err(|_| broken())
}

fn context(address: &str, username: &str, router: &str) -> String {
    format!("{router} {address} {username}")
}

impl Saved {
    /// Asks for Windows Hello, then returns the password.
    pub fn password(&self) -> Result<String> {
        if self.sealed.len() < CHALLENGE {
            return Err(err("saved", "No sign-in is saved."));
        }
        let secret = hello_sign(&self.sealed[..CHALLENGE], false)?;
        open(&secret, &self.sealed, &context(&self.address, &self.username, &self.router))
    }
}

/// Replaces whatever was saved before. Asks for Windows Hello.
pub fn save(resource: &str, address: &str, username: &str, password: &str, router: &str) -> Result<()> {
    let challenge = random(CHALLENGE)?;
    let secret = hello_sign(&challenge, true)?;
    let sealed = seal(&secret, &challenge, password, &context(address, username, router))?;
    store(resource, address, username, router, &sealed)
}

fn store(resource: &str, address: &str, username: &str, router: &str, sealed: &[u8]) -> Result<()> {
    remove(resource);
    // The vault has one name field; an address never contains a space.
    let name = HSTRING::from(format!("{address} {username}"));
    let value = HSTRING::from(format!("v2|{router}|{}", B64.encode(sealed)));
    PasswordCredential::CreatePasswordCredential(&resource.into(), &name, &value)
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

fn remove(resource: &str) {
    if let Ok(vault) = PasswordVault::new() {
        for c in entries(resource) {
            let _ = vault.Remove(&c);
        }
    }
}

pub fn get(resource: &str) -> Option<Saved> {
    let c = entries(resource).into_iter().next()?;
    c.RetrievePassword().ok()?;
    let name = c.UserName().ok()?.to_string();
    let (address, username) = name.split_once(' ')?;
    let value = c.Password().ok()?.to_string();
    let Some((router, data)) = value.strip_prefix("v2|").and_then(|v| v.split_once('|')) else {
        remove(resource); // saved unencrypted by version 1.0.0: don't keep it
        return None;
    };
    Some(Saved { address: address.into(), username: username.into(), router: router.into(), sealed: B64.decode(data).ok()? })
}

pub fn forget(resource: &str) {
    remove(resource);
    let _ = KeyCredentialManager::DeleteAsync(&HSTRING::from(resource)).and_then(|o| o.join());
}

#[cfg(test)]
mod tests {
    use super::*;

    // Stands in for the Hello signature, which needs a person.
    const SECRET: &[u8] = b"test-signature";

    #[test]
    fn only_the_right_key_and_router_open_it() {
        let sealed = seal(SECRET, &[7; CHALLENGE], "admin-test", "AA admin").unwrap();
        assert!(!String::from_utf8_lossy(&sealed).contains("admin-test"));
        assert_eq!(open(SECRET, &sealed, "AA admin").unwrap(), "admin-test");
        assert!(open(b"other", &sealed, "AA admin").is_err());
        assert!(open(SECRET, &sealed, "BB admin").is_err());
    }

    #[test]
    fn stores_reads_and_drops_old_plain_entries() {
        let resource = "RouterRust-selftest";
        store(resource, "127.0.0.1:8088", "admin user", "", b"sealed").unwrap();
        let s = get(resource).unwrap();
        assert_eq!((s.address.as_str(), s.username.as_str(), s.sealed.as_slice()), ("127.0.0.1:8088", "admin user", b"sealed".as_slice()));
        let old = PasswordCredential::CreatePasswordCredential(&resource.into(), &"192.168.8.1 admin".into(), &"admin-test".into()).unwrap();
        remove(resource);
        PasswordVault::new().unwrap().Add(&old).unwrap();
        assert!(get(resource).is_none());
        assert!(entries(resource).is_empty());
    }
}
