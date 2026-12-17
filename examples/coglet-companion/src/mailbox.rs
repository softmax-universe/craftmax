//! Priority-ordered, drop-safe mailbox for the thread-affine guest owner.
use std::{
    collections::VecDeque,
    sync::{Arc, Condvar, Mutex},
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
        let mut inner = self.0.state.lock().ok()?;
        loop {
            if let Some(item) = inner.control.pop_front() {
                return Some(item);
            }
            if let Some(item) = inner.outcomes.pop_front() {
                return Some(item);
            }
            if let Some(item) = inner.work.pop_front() {
                return Some(item);
            }
            if let Some(item) = inner.latest_obs.take() {
                return Some(item);
            }
            if inner.closed {
                return None;
            }
            inner = self.0.ready.wait(inner).ok()?;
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
