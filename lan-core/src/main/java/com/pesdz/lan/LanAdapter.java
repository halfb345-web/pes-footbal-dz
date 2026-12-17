package com.pesdz.lan;

public abstract class LanAdapter implements LanListener {
    public void onState(State state, String info) {}
    public void onReliable(int type, byte[] data) {}
    public void onFast(int type, int seq, byte[] data) {}
    public void onPing(int rttMs) {}
    public void onPeer(Peer event, String name) {}
}
