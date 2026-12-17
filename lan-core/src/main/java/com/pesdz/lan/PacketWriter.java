package com.pesdz.lan;

import java.nio.ByteBuffer;
import java.nio.charset.Charset;

/** Compact packet builder. putQuant() stores a float in 16 bits inside [min,max]. */
public final class PacketWriter {
    private ByteBuffer b = ByteBuffer.allocate(64);

    private void need(int n) {
        if (b.remaining() >= n) return;
        ByteBuffer nb = ByteBuffer.allocate(Math.max(b.capacity() * 2, b.position() + n));
        b.flip();
        nb.put(b);
        b = nb;
    }

    public PacketWriter putByte(int v) { need(1); b.put((byte) v); return this; }
    public PacketWriter putShort(int v) { need(2); b.putShort((short) v); return this; }
    public PacketWriter putInt(int v) { need(4); b.putInt(v); return this; }
    public PacketWriter putLong(long v) { need(8); b.putLong(v); return this; }
    public PacketWriter putFloat(float v) { need(4); b.putFloat(v); return this; }

    public PacketWriter putQuant(float v, float min, float max) {
        float c = Math.max(min, Math.min(max, v));
        return putShort(Math.round((c - min) / (max - min) * 65535f));
    }

    public PacketWriter putString(String s) {
        byte[] d = s.getBytes(Charset.forName("UTF-8"));
        putShort(d.length);
        need(d.length);
        b.put(d);
        return this;
    }

    public byte[] toBytes() {
        byte[] r = new byte[b.position()];
        System.arraycopy(b.array(), 0, r, 0, r.length);
        return r;
    }
}
