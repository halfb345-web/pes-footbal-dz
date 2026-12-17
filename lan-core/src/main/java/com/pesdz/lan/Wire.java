package com.pesdz.lan;

import java.io.*;
import java.util.zip.*;

/** TCP framing: [int len][byte type|0x80 if deflated][payload]. */
final class Wire {
    private Wire() {}

    static final class Frame {
        final int type;
        final byte[] data;
        Frame(int type, byte[] data) { this.type = type; this.data = data; }
    }

    static void write(DataOutputStream out, int type, byte[] payload) throws IOException {
        if (payload == null) payload = new byte[0];
        int t = type;
        if (payload.length > 128) {
            byte[] c = deflate(payload);
            if (c.length < payload.length) { payload = c; t |= 0x80; }
        }
        synchronized (out) {
            out.writeInt(payload.length + 1);
            out.writeByte(t);
            out.write(payload);
            out.flush();
        }
    }

    static Frame read(DataInputStream in) throws IOException {
        int len = in.readInt();
        if (len < 1 || len > Proto.MAX_FRAME) throw new IOException("bad frame length " + len);
        int t = in.readUnsignedByte();
        byte[] data = new byte[len - 1];
        in.readFully(data);
        if ((t & 0x80) != 0) { data = inflate(data); t &= 0x7F; }
        return new Frame(t, data);
    }

    static byte[] deflate(byte[] d) {
        Deflater df = new Deflater(Deflater.BEST_SPEED);
        try {
            df.setInput(d);
            df.finish();
            ByteArrayOutputStream bo = new ByteArrayOutputStream(d.length);
            byte[] buf = new byte[1024];
            while (!df.finished()) bo.write(buf, 0, df.deflate(buf));
            return bo.toByteArray();
        } finally { df.end(); }
    }

    static byte[] inflate(byte[] d) throws IOException {
        Inflater inf = new Inflater();
        try {
            inf.setInput(d);
            ByteArrayOutputStream bo = new ByteArrayOutputStream(d.length * 3);
            byte[] buf = new byte[1024];
            while (!inf.finished()) {
                int n = inf.inflate(buf);
                if (n == 0 && (inf.needsInput() || inf.needsDictionary())) throw new IOException("truncated");
                bo.write(buf, 0, n);
                if (bo.size() > Proto.MAX_FRAME * 4) throw new IOException("inflate too large");
            }
            return bo.toByteArray();
        } catch (DataFormatException e) {
            throw new IOException(e);
        } finally { inf.end(); }
    }

    static void closeQuiet(Closeable c) {
        if (c != null) try { c.close(); } catch (IOException ignored) {}
    }
}
