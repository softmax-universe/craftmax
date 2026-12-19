import Foundation
import Darwin

// The open descriptor owns the lock until process exit. Never unlink the lock
// file: that would let two contenders lock different inodes at the same path.
final class WorkspaceInstance {
    private var descriptor: Int32 = -1
    func acquire() throws -> Bool {
        let path = ProcessInfo.processInfo.environment["CRAFTMAX_INSTANCE_LOCK_FILE"]
            ?? NSHomeDirectory() + "/Library/Application Support/CraftMax/instance.lock"
        let url = URL(fileURLWithPath: path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        descriptor = Darwin.open(path, O_CREAT | O_RDWR | O_CLOEXEC | O_NOFOLLOW, S_IRUSR | S_IWUSR)
        guard descriptor >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
        if flock(descriptor, LOCK_EX | LOCK_NB) == 0 { return true }
        let code = errno
        Darwin.close(descriptor); descriptor = -1
        if code == EWOULDBLOCK { return false }
        throw POSIXError(POSIXErrorCode(rawValue: code) ?? .EIO)
    }
    deinit { if descriptor >= 0 { Darwin.close(descriptor) } }
}
