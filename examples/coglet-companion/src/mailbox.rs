//! Priority-ordered, drop-safe mailbox for the thread-affine guest owner.
use std::{
    collections::VecDeque,
    sync::{Arc, Condvar, Mutex, mpsc::RecvTimeoutError},
    time::Instant,
};

const WORK_CAPACITY: usize = 32;

struct Inner<T> {
    control: VecDeque<T>,
    outcomes: VecDeque<T>,
    work: VecDeque<T>,
    latest_obs: Option<T>,
    senders: usize,
    closed: bool,
}

struct Shared<T> {
    state: Mutex<Inner<T>>,
    ready: Condvar,
}

pub(crate) struct OwnerTx<T>(Arc<Shared<T>>);
pub(crate) struct OwnerRx<T>(Arc<Shared<T>>);

pub(crate) fn channel<T>() -> (OwnerTx<T>, OwnerRx<T>) {
    let shared = Arc::new(Shared {
        state: Mutex::new(Inner {
            control: VecDeque::new(),
            outcomes: VecDeque::new(),
            work: VecDeque::with_capacity(WORK_CAPACITY),
            latest_obs: None,
            senders: 1,
            closed: false,
        }),
        ready: Condvar::new(),
    });
    (OwnerTx(shared.clone()), OwnerRx(shared))
}

impl<T> Clone for OwnerTx<T> {
    fn clone(&self) -> Self {
        if let Ok(mut inner) = self.0.state.lock() {
            inner.senders = inner.senders.saturating_add(1);
        }
        Self(self.0.clone())
    }
}

impl<T> Drop for OwnerTx<T> {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.0.state.lock() {
            inner.senders = inner.senders.saturating_sub(1);
            if inner.senders == 0 {
                inner.closed = true;
                self.0.ready.notify_all();
            }
        }
    }
}

impl<T> OwnerTx<T> {
    pub(crate) fn send_control(&self, item: T) -> Result<(), &'static str> {
        let mut inner = self
            .0
            .state
            .lock()
            .map_err(|_| "daemon owner unavailable")?;
        if inner.closed {
            return Err("daemon owner unavailable");
        }
        inner.control.push_back(item);
        self.0.ready.notify_one();
        Ok(())
    }

    pub(crate) fn send_outcome(&self, item: T) -> Result<(), &'static str> {
        let mut inner = self
            .0
            .state
            .lock()
            .map_err(|_| "daemon owner unavailable")?;
        if inner.closed {
            return Err("daemon owner unavailable");
        }
        inner.outcomes.push_back(item);
        self.0.ready.notify_one();
        Ok(())
    }

    pub(crate) fn send_latest_obs(&self, item: T) -> Result<(), &'static str> {
        let mut inner = self
            .0
            .state
            .lock()
            .map_err(|_| "daemon owner unavailable")?;
        if inner.closed {
            return Err("daemon owner unavailable");
        }
        inner.latest_obs = Some(item);
        self.0.ready.notify_one();
        Ok(())
    }

    pub(crate) fn try_send_work(&self, item: T) -> Result<(), &'static str> {
        let mut inner = self
            .0
            .state
            .lock()
            .map_err(|_| "daemon busy or unavailable")?;
        if inner.closed || inner.work.len() >= WORK_CAPACITY {
            return Err("daemon busy or unavailable");
        }
        inner.work.push_back(item);
        self.0.ready.notify_one();
        Ok(())
    }
}

impl<T> OwnerRx<T> {
    pub(crate) fn blocking_recv(&mut self) -> Option<T> {
        self.recv_deadline(None).ok()
    }

    /// Wait on the same priority queues until work, closure, or the deadline.
    pub(crate) fn recv_deadline(
        &mut self,
        deadline: Option<Instant>,
    ) -> Result<T, RecvTimeoutError> {
        let mut inner = self
            .0
            .state
            .lock()
            .map_err(|_| RecvTimeoutError::Disconnected)?;
        loop {
            if let Some(item) = inner
                .control
                .pop_front()
                .or_else(|| inner.outcomes.pop_front())
                .or_else(|| inner.work.pop_front())
                .or_else(|| inner.latest_obs.take())
            {
                return Ok(item);
            }
            if inner.closed {
                return Err(RecvTimeoutError::Disconnected);
            }
            inner = match deadline {
                Some(deadline) => {
                    let remaining = deadline
                        .checked_duration_since(Instant::now())
                        .ok_or(RecvTimeoutError::Timeout)?;
                    // Recheck queues and the absolute deadline after every wake,
                    // including spurious wakes; never restart the timeout.
                    self.0
                        .ready
                        .wait_timeout(inner, remaining)
                        .map_err(|_| RecvTimeoutError::Disconnected)?
                        .0
                }
                None => self
                    .0
                    .ready
                    .wait(inner)
                    .map_err(|_| RecvTimeoutError::Disconnected)?,
            };
        }
    }
}

impl<T> Drop for OwnerRx<T> {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.0.state.lock() {
            inner.closed = true;
            self.0.ready.notify_all();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{thread, time::Duration};

    #[test]
    fn deadline_times_out_without_closing_mailbox() {
        let (tx, mut rx) = channel();
        let deadline = Instant::now() + Duration::from_millis(25);
        assert_eq!(
            rx.recv_deadline(Some(deadline)),
            Err(RecvTimeoutError::Timeout)
        );
        assert!(Instant::now() >= deadline);
        tx.try_send_work(7).unwrap();
        assert_eq!(rx.blocking_recv(), Some(7));
    }

    #[test]
    fn normal_arrival_wakes_deadline_receive() {
        let (tx, mut rx) = channel();
        let sender = thread::spawn(move || {
            thread::sleep(Duration::from_millis(25));
            tx.try_send_work(7).unwrap();
        });
        assert_eq!(
            rx.recv_deadline(Some(Instant::now() + Duration::from_secs(5))),
            Ok(7)
        );
        sender.join().unwrap();
    }

    #[test]
    fn urgent_priority_is_preserved_even_at_deadline() {
        let (tx, mut rx) = channel();
        tx.send_latest_obs(4).unwrap();
        tx.send_latest_obs(5).unwrap();
        tx.try_send_work(3).unwrap();
        tx.send_outcome(2).unwrap();
        tx.send_control(1).unwrap();
        let deadline = Instant::now();
        for item in [1, 2, 3, 5] {
            assert_eq!(rx.recv_deadline(Some(deadline)), Ok(item));
        }
    }

    #[test]
    fn last_sender_drop_wakes_receiver_and_queued_work_drains() {
        let (tx, mut rx) = channel();
        tx.try_send_work(7).unwrap();
        let last = tx.clone();
        drop(tx);
        assert_eq!(rx.blocking_recv(), Some(7));
        let sender = thread::spawn(move || {
            thread::sleep(Duration::from_millis(25));
            drop(last);
        });
        assert_eq!(
            rx.recv_deadline(Some(Instant::now() + Duration::from_secs(5))),
            Err(RecvTimeoutError::Disconnected)
        );
        assert_eq!(rx.blocking_recv(), None);
        sender.join().unwrap();
    }
}
