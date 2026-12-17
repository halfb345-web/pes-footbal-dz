package com.pesdz.lan;

import java.util.ArrayDeque;

/**
 * Client-side prediction with server reconciliation: apply your own input immediately,
 * and when the host acknowledges input #n with its authoritative state, replay the
 * inputs the host has not seen yet on top of it.
 */
public final class Prediction<S, I> {
    public interface Stepper<S, I> { S step(S state, I input, float dt); }

    private static final class Pending<I> {
        final int seq; final I input; final float dt;
        Pending(int seq, I input, float dt) { this.seq = seq; this.input = input; this.dt = dt; }
    }

    private final Stepper<S, I> stepper;
    private final ArrayDeque<Pending<I>> pending = new ArrayDeque<>();
    private S state;
    private int seq;

    public Prediction(S initial, Stepper<S, I> stepper) {
        this.state = initial;
        this.stepper = stepper;
    }

    /** Apply input locally now; returns the sequence number to send with the input. */
    public synchronized int predict(I input, float dt) {
        seq++;
        pending.addLast(new Pending<>(seq, input, dt));
        state = stepper.step(state, input, dt);
        return seq;
    }

    /** Host says: state after processing input ackSeq is authoritative. */
    public synchronized S reconcile(int ackSeq, S authoritative) {
        while (!pending.isEmpty() && pending.peekFirst().seq <= ackSeq) pending.removeFirst();
        S s = authoritative;
        for (Pending<I> p : pending) s = stepper.step(s, p.input, p.dt);
        state = s;
        return s;
    }

    public synchronized S state() { return state; }
}
