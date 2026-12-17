package com.pesdz.lan;

/**
 * Time-stamped state history. sample() = interpolation (render a little in the past,
 * e.g. now - 100 ms) with short extrapolation; at() = lag compensation (host rewinds
 * to the moment the other player actually saw/pressed).
 */
public final class SnapshotBuffer {
    private final int cap;
    private final long[] ts;
    private final float[][] vals;
    private int head, size;
    private final long maxExtrapolateMs;

    public SnapshotBuffer(int capacity, long maxExtrapolateMs) {
        this.cap = capacity;
        this.ts = new long[capacity];
        this.vals = new float[capacity][];
        this.maxExtrapolateMs = maxExtrapolateMs;
    }

    public SnapshotBuffer() { this(128, 100); }

    public synchronized void add(long timeMs, float[] v) {
        if (size > 0 && timeMs <= ts[(head + size - 1) % cap]) return; // old or duplicate
        if (size == cap) { head = (head + 1) % cap; size--; }
        int slot = (head + size) % cap;
        ts[slot] = timeMs;
        vals[slot] = v.clone();
        size++;
    }

    public synchronized float[] sample(long t) { return get(t, true); }

    /** State at time t without extrapolation (null when empty). */
    public synchronized float[] at(long t) { return get(t, false); }

    public synchronized long latestTime() { return size == 0 ? -1 : ts[(head + size - 1) % cap]; }

    private float[] get(long t, boolean extrapolate) {
        if (size == 0) return null;
        int newest = (head + size - 1) % cap;
        if (t >= ts[newest]) {
            float[] last = vals[newest].clone();
            if (extrapolate && size >= 2) {
                int prev = (head + size - 2) % cap;
                long dt = ts[newest] - ts[prev];
                long over = Math.min(t - ts[newest], maxExtrapolateMs);
                if (dt > 0 && over > 0) {
                    for (int i = 0; i < last.length; i++)
                        last[i] += (vals[newest][i] - vals[prev][i]) * ((float) over / dt);
                }
            }
            return last;
        }
        if (t <= ts[head]) return vals[head].clone();
        for (int i = size - 2; i >= 0; i--) {
            int a = (head + i) % cap, b = (head + i + 1) % cap;
            if (ts[a] <= t) {
                float k = (float) (t - ts[a]) / (float) (ts[b] - ts[a]);
                float[] r = new float[vals[a].length];
                for (int j = 0; j < r.length; j++) r[j] = vals[a][j] + (vals[b][j] - vals[a][j]) * k;
                return r;
            }
        }
        return vals[head].clone();
    }
}
