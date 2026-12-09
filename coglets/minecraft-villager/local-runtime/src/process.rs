//! Private process lifecycle only; no guest or actuator policy.
use anyhow::Result;
use std::future::Future;

/// Finish native owners AND Tokio teardown before releasing a terminal receipt
/// to the inherited pipe. Runtime drop joins workers and outstanding blocking
/// work; it must not happen after the parent starts its short OS-exit deadline.
/// The parent still bounds the entire exchange and requires a clean OS exit.
pub fn finish<T>(serve: impl Future<Output = Result<T>>) -> Result<T> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let result = runtime.block_on(serve);
    drop(runtime);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex, mpsc};

    struct Owner(mpsc::Sender<()>);
    impl Drop for Owner {
        fn drop(&mut self) {
            self.0.send(()).unwrap();
        }
    }

    #[test]
    fn terminal_value_follows_owner_and_runtime_destruction() {
        let retired = Arc::new(Mutex::new(false));
        let worker_retired = retired.clone();
        let receipt = finish(async move {
            let (release, wait) = mpsc::channel();
            let _owner = Owner(release);
            // Deliberately unjoined here: runtime destruction must still join
            // native blocking cleanup before finish can return the receipt.
            tokio::task::spawn_blocking(move || {
                wait.recv().unwrap();
                *worker_retired.lock().unwrap() = true;
            });
            Ok("stopped")
        })
        .unwrap();
        assert_eq!(receipt, "stopped");
        assert!(*retired.lock().unwrap());
    }

    #[test]
    fn teardown_does_not_turn_failure_into_a_terminal_receipt() {
        let result: Result<()> = finish(async { anyhow::bail!("native cleanup failed") });
        assert_eq!(result.unwrap_err().to_string(), "native cleanup failed");
    }
}
