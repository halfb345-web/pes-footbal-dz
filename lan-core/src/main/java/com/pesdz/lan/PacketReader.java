package com.pesdz.lan;

import java.nio.ByteBuffer;
import java.nio.charset.Charset;

public final class PacketReader {
    private final ByteBuffer b;

    public PacketReader(byte[] data) { b = ByteBuffer.wrap(data); }

    public int getByte() { return b.get() & 0xFF; }
    public int getShort() { return b.getShort() & 0xFFFF; }
    public int getInt() { return b.getInt(); }
    public long getLong() { return b.getLong(); }
    public float getFloat() { return b.getFloat(); }
    public int remaining() { return b.remaining(); }

    public float getQuant(float min, float max) { return min + getShort() / 65535f * (max - min); }

    public String getString() {
        byte[] d = new byte[getShort()];
        b.get(d);
        return new String(d, Charset.forName("UTF-8"));
    }
}
