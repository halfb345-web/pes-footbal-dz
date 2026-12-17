package com.pesdz.lan;

/** Callbacks arrive on network threads. Post to your game/UI thread if needed. */
public interface LanListener {
    enum Peer { JOINED, LOST, RESUMED, LEFT }

    void onState(State state, String info);

    /** Reliable, ordered message (TCP). type >= Proto.USER. */
    void onReliable(int type, byte[] data);

    /** Fast message (UDP). Old/out-of-order packets are already dropped. */
    void onFast(int type, int seq, byte[] data);

    void onPing(int rttMs);

    void onPeer(Peer event, String name);
}
