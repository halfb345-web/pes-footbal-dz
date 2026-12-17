package com.pesdz.lan;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Guest side (player 2). Connects by IP, keeps the link alive, and reconnects
 * automatically (same session token) for {@link Proto#GRACE_MS}.
 */
public class LanClient {
    private final String name;
    private final LanListener L;
    private final AtomicInteger txSeq = new AtomicInteger();

    private volatile boolean stopped = true;
    private volatile State state = State.IDLE;
    private volatile Socket sock;
    private volatile DataOutputStream out;
    private DatagramSocket udp;
    private InetAddress hostAddr;
    private int port;
    private volatile long token;
    private volatile long lastRx;
    private volatile int pingMs = -1;
    private volatile long clockOffset;
    private volatile boolean hasOffset;
    private boolean hasSeq;
    private int lastSeq;

    public LanClient(String playerName, LanListener listener) {
        this.name = playerName;
        this.L = listener;
    }

    public void connect(String ip) { connect(ip, Proto.GAME_PORT); }

    public void connect(final String ip, final int tcpPort) {
        disconnect();
        stopped = false;
        token = 0;
        hasOffset = false;
        pingMs = -1;
        port = tcpPort;
        setState(State.CONNECTING, ip);
        Thread t = new Thread(() -> {
            try {
                hostAddr = InetAddress.getByName(ip);
                udp = new DatagramSocket();
            } catch (IOException e) {
                stopped = true;
                setState(State.DISCONNECTED, "bad address");
                return;
            }
            daemon("lan-udp-rx", this::udpLoop);
            daemon("lan-monitor", this::monitor);
            run();
        }, "lan-client");
        t.setDaemon(true);
        t.start();
    }

    public void disconnect() {
        if (stopped) return;
        stopped = true;
        try {
            DataOutputStream o = out;
            if (o != null && state == State.CONNECTED) Wire.write(o, Proto.BYE, null);
        } catch (IOException ignored) {}
        Wire.closeQuiet(sock);
        if (udp != null) udp.close();
        setState(State.DISCONNECTED, "left");
    }

    public State getState() { return state; }
    public int getPingMs() { return pingMs; }
    public boolean isConnected() { return state == State.CONNECTED; }

    /** Host clock estimate in ms (for interpolation / lag compensation). */
    public long hostTimeMillis() { return System.currentTimeMillis() + clockOffset; }

    public void sendReliable(int type, byte[] data) {
        if (type < Proto.USER) throw new IllegalArgumentException("type must be >= " + Proto.USER);
        DataOutputStream o = out;
        if (o == null || state != State.CONNECTED) return;
        try { Wire.write(o, type, data); } catch (IOException e) { Wire.closeQuiet(sock); }
    }

    public void sendFast(int type, byte[] data) {
        if (type < Proto.USER) throw new IllegalArgumentException("type must be >= " + Proto.USER);
        if (state != State.CONNECTED) return;
        int n = data == null ? 0 : data.length;
        ByteBuffer b = ByteBuffer.allocate(Proto.UDP_HEADER + n);
        b.put(Proto.UDP_MAGIC).putLong(token).put((byte) type).putInt(txSeq.incrementAndGet());
        if (n > 0) b.put(data);
        sendUdp(b);
    }

    /** Test hook: cut the TCP link to simulate a Wi-Fi drop. */
    public void debugDropConnection() { Wire.closeQuiet(sock); }

    // ------------------------------------------------------------------ core

    private void run() {
        boolean everConnected = false;
        int attempts = 0;
        long lostAt = 0;
        while (!stopped) {
            boolean ok = false, rejected = false, bye = false;
            String why = "";
            Socket s = new Socket();
            try {
                setState(everConnected ? State.RECONNECTING : State.CONNECTING, hostAddr.getHostAddress());
                s.connect(new InetSocketAddress(hostAddr, port), 3000);
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);
                s.setSoTimeout(4000);
                DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
                DataOutputStream o = new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));

                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                DataOutputStream d = new DataOutputStream(bo);
                d.writeInt(Proto.VERSION);
                d.writeLong(token);
                d.writeUTF(name);
                Wire.write(o, Proto.HELLO, bo.toByteArray());

                Wire.Frame f = Wire.read(in);
                if (f.type == Proto.REJECT) { rejected = true; why = new String(f.data, "UTF-8"); }
                else if (f.type != Proto.WELCOME) throw new IOException("bad reply");
                else {
                    token = ByteBuffer.wrap(f.data).getLong();
                    s.setSoTimeout(0);
                    sock = s;
                    out = o;
                    lastRx = System.currentTimeMillis();
                    ok = true;
                    everConnected = true;
                    attempts = 0;
                    setState(State.CONNECTED, hostAddr.getHostAddress());
                    sendPing();
                    while (!stopped) {
                        Wire.Frame fr = Wire.read(in);
                        lastRx = System.currentTimeMillis();
                        if (fr.type == Proto.BYE) { bye = true; break; }
                        if (fr.type >= Proto.USER) L.onReliable(fr.type, fr.data);
                    }
                }
            } catch (IOException ignored) {
            } finally {
                Wire.closeQuiet(s);
            }
            if (stopped) return;
            if (rejected) { fail("rejected: " + why); return; }
            if (bye) { fail("host left"); return; }
            if (ok) lostAt = System.currentTimeMillis();
            if (!everConnected) {
                if (++attempts >= 3) { fail("could not connect"); return; }
            } else if (System.currentTimeMillis() - lostAt > Proto.GRACE_MS) {
                fail("connection lost");
                return;
            }
            setState(everConnected ? State.RECONNECTING : State.CONNECTING, "retrying");
            try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
        }
    }

    private void fail(String why) {
        stopped = true;
        if (udp != null) udp.close();
        setState(State.DISCONNECTED, why);
    }

    /** Heartbeat + UDP ping + dead-link detection. */
    private void monitor() {
        while (!stopped) {
            try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
            if (state != State.CONNECTED) continue;
            if (System.currentTimeMillis() - lastRx > Proto.TIMEOUT_MS) { Wire.closeQuiet(sock); continue; }
            try {
                DataOutputStream o = out;
                if (o != null) Wire.write(o, Proto.HEARTBEAT, ByteBuffer.allocate(4).putInt(pingMs).array());
            } catch (IOException e) { Wire.closeQuiet(sock); continue; }
            sendPing();
        }
    }

    private void sendPing() {
        ByteBuffer b = ByteBuffer.allocate(Proto.UDP_HEADER + 8);
        b.put(Proto.UDP_MAGIC).putLong(token).put((byte) Proto.U_PING).putInt(txSeq.incrementAndGet());
        b.putLong(System.nanoTime());
        sendUdp(b);
    }

    private void sendUdp(ByteBuffer b) {
        try { udp.send(new DatagramPacket(b.array(), b.position(), hostAddr, port)); }
        catch (IOException ignored) {}
    }

    private void udpLoop() {
        byte[] buf = new byte[2048];
        DatagramPacket dp = new DatagramPacket(buf, buf.length);
        while (!stopped) {
            try {
                dp.setLength(buf.length);
                udp.receive(dp);
                if (dp.getLength() < Proto.UDP_HEADER) continue;
                ByteBuffer b = ByteBuffer.wrap(buf, 0, dp.getLength());
                if (b.get() != Proto.UDP_MAGIC) continue;
                if (b.getLong() != token) continue;
                int type = b.get() & 0xFF;
                int seq = b.getInt();
                lastRx = System.currentTimeMillis();
                if (type == Proto.U_PONG && b.remaining() >= 16) {
                    long ts = b.getLong();
                    long hostMs = b.getLong();
                    int rtt = (int) Math.max(1, (System.nanoTime() - ts) / 1000000L);
                    pingMs = pingMs < 0 ? rtt : (pingMs * 3 + rtt) / 4;
                    long off = hostMs + rtt / 2 - System.currentTimeMillis();
                    if (!hasOffset) { clockOffset = off; hasOffset = true; }
                    else if (rtt <= pingMs * 3 / 2 + 2) clockOffset = (clockOffset * 4 + off) / 5;
                    L.onPing(pingMs);
                } else if (type >= Proto.USER && acceptSeq(seq)) {
                    byte[] d = new byte[b.remaining()];
                    b.get(d);
                    L.onFast(type, seq, d);
                }
            } catch (IOException e) {
                if (stopped || udp.isClosed()) return;
            }
        }
    }

    private synchronized boolean acceptSeq(int seq) {
        if (!hasSeq) { hasSeq = true; lastSeq = seq; return true; }
        if (seq - lastSeq > 0) { lastSeq = seq; return true; }
        return false;
    }

    private void setState(State s, String info) {
        state = s;
        L.onState(s, info);
    }

    private static void daemon(String n, Runnable r) {
        Thread t = new Thread(r, n);
        t.setDaemon(true);
        t.start();
    }
}
