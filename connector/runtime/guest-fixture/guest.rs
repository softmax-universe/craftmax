//! Test-only no_std guest: parses its actual event batch, never host instructions.
#![no_std]
include!(concat!(env!("OUT_DIR"), "/actions.rs"));
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
#[link(wasm_import_module = "coglet_v0")]
unsafe extern "C" {
    fn emit(ptr: i32, len: i32) -> i32;
}
#[link(wasm_import_module = "wasi_snapshot_preview1")]
unsafe extern "C" {
    fn path_open(
        fd: u32,
        flags: u32,
        path: *const u8,
        len: u32,
        oflags: u32,
        rights: u64,
        inherit: u64,
        fdflags: u32,
        opened: *mut u32,
    ) -> u32;
    fn fd_read(fd: u32, iovs: *const u32, n: u32, read: *mut u32) -> u32;
    fn fd_close(fd: u32) -> u32;
}
// Read the runtime-owned inbox through the transactional WASI filesystem only.
fn receipt(wake: &[u8]) -> bool {
    let wake_id = field(wake, b"id").and_then(text).unwrap();
    let (_, index, _) = head(field(wake, b"index").unwrap()).unwrap();
    let mut fd = 0;
    if unsafe { path_open(4, 0, b"inbox.jsonl".as_ptr(), 11, 0, 2, 0, 0, &mut fd) } != 0 {
        panic!();
    }
    let mut buf = [0u8; 8192];
    let mut n = 0;
    let iov = [buf.as_mut_ptr() as u32, buf.len() as u32];
    let errno = unsafe { fd_read(fd, iov.as_ptr(), 1, &mut n) };
    unsafe {
        fd_close(fd);
    }
    if errno != 0 || n as usize == buf.len() {
        panic!();
    }
    let line = buf[..n as usize].split(|b| *b == b'\n').nth(index).unwrap();
    if jtext(jfield(line, b"id").unwrap()) != Some(wake_id) {
        panic!();
    }
    let event = jfield(line, b"event").unwrap();
    let payload = jfield(event, b"payload").unwrap();
    jtext(jfield(event, b"kind").unwrap()) == Some(b"action.outcome")
        && jtext(jfield(payload, b"id").unwrap()) == Some(b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        && jtext(jfield(payload, b"status").unwrap()) == Some(b"succeeded")
}
// Canonical runtime JSONL has no whitespace. Skip nested values without searching
// their text, so a nested result cannot masquerade as envelope status or identity.
fn jsize(v: &[u8], depth: u8) -> Option<usize> {
    if depth > 64 {
        return None;
    }
    match *v.first()? {
        b'"' => {
            let mut at = 1;
            while at < v.len() {
                match v[at] {
                    b'\\' => at += 2,
                    b'"' => return Some(at + 1),
                    _ => at += 1,
                }
            }
            None
        }
        b'{' | b'[' => {
            let end = if v[0] == b'{' { b'}' } else { b']' };
            let mut at = 1;
            while *v.get(at)? != end {
                if matches!(v[at], b',' | b':') {
                    at += 1;
                } else {
                    at += jsize(v.get(at..)?, depth + 1)?;
                }
            }
            Some(at + 1)
        }
        _ => Some(
            v.iter()
                .position(|b| matches!(b, b',' | b'}' | b']'))
                .unwrap_or(v.len()),
        ),
    }
}
fn jtext(v: &[u8]) -> Option<&[u8]> {
    if v.first() == Some(&b'"') && v.last() == Some(&b'"') {
        v.get(1..v.len() - 1)
    } else {
        None
    }
}
fn jfield<'a>(v: &'a [u8], key: &[u8]) -> Option<&'a [u8]> {
    if v.first() != Some(&b'{') {
        return None;
    }
    let mut at = 1;
    while *v.get(at)? != b'}' {
        let k = &v[at..];
        let n = jsize(k, 0)?;
        at += n;
        if *v.get(at)? != b':' {
            return None;
        }
        at += 1;
        let n = jsize(v.get(at..)?, 0)?;
        if jtext(&k[..jsize(k, 0)?]) == Some(key) {
            return v.get(at..at + n);
        }
        at += n;
        if *v.get(at)? == b',' {
            at += 1;
        }
    }
    None
}
static mut INPUT: [u8; 65536] = [0; 65536];
#[unsafe(no_mangle)]
pub extern "C" fn abi_alloc(n: u32) -> *mut u8 {
    if n > 65536 {
        core::arch::wasm32::unreachable()
    }
    core::ptr::addr_of_mut!(INPUT).cast()
}
// Minimal definite-length CBOR reader. Runtime validates canonical profile first.
fn head(v: &[u8]) -> Option<(u8, usize, usize)> {
    let b = *v.first()?;
    let (n, used) = match b & 31 {
        n @ 0..=23 => (n as u64, 1),
        24 => (*v.get(1)? as u64, 2),
        25 => (u16::from_be_bytes(v.get(1..3)?.try_into().ok()?) as u64, 3),
        26 => (u32::from_be_bytes(v.get(1..5)?.try_into().ok()?) as u64, 5),
        27 => (u64::from_be_bytes(v.get(1..9)?.try_into().ok()?), 9),
        _ => return None,
    };
    // Integers are skipped, not interpreted; lengths are bounded by the frame.
    Some((b >> 5, n as usize, used))
}
fn size(v: &[u8], depth: u8) -> Option<usize> {
    if depth > 64 {
        return None;
    }
    let (m, n, mut at) = head(v)?;
    match m {
        0 | 1 | 7 => (),
        3 => {
            at = at.checked_add(n)?;
            v.get(..at)?;
        }
        4 | 5 => {
            for _ in 0..n.checked_mul(if m == 5 { 2 } else { 1 })? {
                at += size(v.get(at..)?, depth + 1)?;
            }
        }
        _ => return None,
    }
    Some(at)
}
fn text(v: &[u8]) -> Option<&[u8]> {
    let (m, n, h) = head(v)?;
    if m != 3 {
        return None;
    }
    v.get(h..h + n)
}
fn field<'a>(v: &'a [u8], key: &[u8]) -> Option<&'a [u8]> {
    let (m, n, mut at) = head(v)?;
    if m != 5 {
        return None;
    }
    for _ in 0..n {
        let k = v.get(at..)?;
        at += size(k, 0)?;
        let val = v.get(at..)?;
        let len = size(val, 0)?;
        if text(k)? == key {
            return val.get(..len);
        }
        at += len;
    }
    None
}
fn eq_field(v: &[u8], k: &[u8], value: &[u8]) -> bool {
    field(v, k).and_then(text) == Some(value)
}
fn send(action: &[u8], now: u64) -> i32 {
    let mut raw = [0u8; 1024];
    raw[..action.len()].copy_from_slice(action);
    let deadline = field(action, b"deadline").unwrap();
    let offset = deadline.as_ptr() as usize - action.as_ptr() as usize;
    // Replace the template uint64 with a canonical-width absolute deadline.
    let deadline = now.checked_add(30_000_000).unwrap();
    let width = if deadline <= u32::MAX as u64 { 4 } else { 8 };
    let encoded = deadline.to_be_bytes();
    raw[offset] = if width == 4 { 0x1a } else { 0x1b };
    raw[offset + 1..offset + 1 + width].copy_from_slice(&encoded[8 - width..]);
    raw.copy_within(offset + 9..action.len(), offset + 1 + width);
    unsafe { emit(raw.as_ptr() as i32, (action.len() - (8 - width)) as i32) }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn handle(ptr: u32, len: u32, _step: u64, now: u64, _seed: u64) -> i32 {
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    let (major, count, mut at) = head(bytes).unwrap();
    if major != 4 {
        return 1;
    }
    for _ in 0..count {
        let event = &bytes[at..];
        let payload = field(event, b"payload").unwrap();
        if eq_field(event, b"kind", b"runtime.timer")
            && eq_field(payload, b"id", b"cccccccccccccccccccccccccccccccc")
        {
            if send(DIG, now) != 0 {
                return 1;
            }
        } else if eq_field(event, b"kind", b"runtime.inbox") && receipt(payload) {
            if send(PLACE, now) != 0 {
                return 1;
            }
        }
        at += size(event, 0).unwrap();
    }
    0
}
