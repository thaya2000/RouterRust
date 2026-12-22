//! One echo at a time through Windows' own ping.exe, so no raw sockets or admin rights.
use crate::client::{err, Result};
use serde::Serialize;
use std::process::Command;

#[derive(Debug, Serialize)]
pub struct Reply {
    pub line: String,
    /// Round trip in milliseconds; None when nothing came back.
    pub ms: Option<u32>,
}

/// A host name or address only: nothing ping.exe could read as an option.
fn valid(host: &str) -> bool {
    !host.is_empty() && host.len() <= 253 && !host.starts_with('-') && host.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c))
}

/// The line after the "Pinging ..." header, and its time ("time=12ms" or "time<1ms").
fn parse(output: &str) -> Reply {
    let mut lines = output.lines().map(str::trim).filter(|l| !l.is_empty());
    let first = lines.next().unwrap_or_default();
    let line = lines.next().filter(|l| !l.starts_with("Ping statistics")).unwrap_or(first).to_string();
    let ms = line.split_once("ms").and_then(|(head, _)| head.rsplit(['=', '<']).next()?.parse().ok());
    Reply { line, ms }
}

/// The full path, so a "ping.exe" dropped next to the app is never run instead.
fn system_ping() -> Result<std::path::PathBuf> {
    let mut dir = [0u16; 260];
    let len = unsafe { windows::Win32::System::SystemInformation::GetSystemDirectoryW(Some(&mut dir)) } as usize;
    if len == 0 || len >= dir.len() {
        return Err(err("unsupported", "Couldn't run ping on this computer."));
    }
    Ok(std::path::PathBuf::from(String::from_utf16_lossy(&dir[..len])).join("ping.exe"))
}

pub fn once(host: &str) -> Result<Reply> {
    let host = host.trim();
    if !valid(host) {
        return Err(err("validation", "Enter a website or address, like google.com or 8.8.8.8."));
    }
    let mut cmd = Command::new(system_ping()?);
    cmd.args(["-n", "1", "-w", "2000", host]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashing up
    }
    let out = cmd.output().map_err(|_| err("unsupported", "Couldn't run ping on this computer."))?;
    Ok(parse(&String::from_utf8_lossy(&out.stdout)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_replies_and_refuses_options() {
        let ok = parse("\r\nPinging 8.8.8.8 with 32 bytes of data:\r\nReply from 8.8.8.8: bytes=32 time=23ms TTL=117\r\n");
        assert_eq!(ok.ms, Some(23));
        assert_eq!(parse("Pinging x:\r\nReply from ::1: time<1ms\r\n").ms, Some(1));
        let lost = parse("Pinging 10.9.9.9 with 32 bytes of data:\r\nRequest timed out.\r\n");
        assert_eq!((lost.ms, lost.line.as_str()), (None, "Request timed out."));
        assert_eq!(parse("Ping request could not find host nope.\r\n").ms, None);
        assert!(valid("google.com") && valid("192.168.8.1") && valid("::1"));
        assert!(!valid("-t") && !valid("a b") && !valid("a&calc") && !valid(""));
    }
}
