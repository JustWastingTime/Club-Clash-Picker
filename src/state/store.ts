import { useSyncExternalStore } from 'react';

/**
 * Something that takes over a store's edits, such as a live-sync room. While attached,
 * `dispatch` hands each action to it instead of applying it, and it pushes the resulting
 * state back with `setState` (it applies the action locally first, so typing stays instant).
 */
export type Interceptor<A> = (action: A) => void;

/** Single owner of a piece of state. Every edit goes through `dispatch`. */
export class ReducerStore<S, A> {
  private state: S;
  private listeners = new Set<() => void>();
  private interceptor: Interceptor<A> | null = null;
  private readonly reduce: (state: S, action: A) => S;

  constructor(initial: S, reduce: (state: S, action: A) => S) {
    this.state = initial;
    this.reduce = reduce;
  }

  getState = (): S => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  dispatch = (action: A): void => {
    if (this.interceptor) {
      this.interceptor(action);
      return;
    }
    this.setState(this.reduce(this.state, action));
  };

  setState = (next: S): void => {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  };

  /** Routes edits through `interceptor` until the returned function is called. */
  intercept(interceptor: Interceptor<A>): () => void {
    this.interceptor = interceptor;
    return () => {
      if (this.interceptor === interceptor) this.interceptor = null;
    };
  }
}

export function useStore<S, A>(store: ReducerStore<S, A>): S {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
