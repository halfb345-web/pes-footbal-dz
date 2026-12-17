package com.pesdz.lan;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.security.SecureRandom;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Host side (player 1). One guest. TCP = reliable messages, UDP = fast messages,
 * UDP broadcast reply = room discovery. The match slot is kept {@link Proto#GRACE_MS}
 * after a drop so the guest can resume without losing the match.
 */
public class LanHost {
    private static final class Guest {
        long token;
        String name;
        volatile Socket sock;
        volatile DataOutputStream out;
        volatile InetSocketAddress udpAddr;
        volatile long lastRx;
        volatile boolean connected;
        volatile long lostAt;
        boolean hasSeq;
        int lastSeq;

        synchronized boolean accept(int seq) {
            if (!hasSeq) { hasSeq = true; lastSeq = seq; return true; }
            if (seq - lastSeq > 0) { lastSeq = seq; return true; }
            return false;
        }
    }

    private final String hostName;
    private final int port, discoveryPort;
    private final LanListener L;
    private final Object lock = new Object();
    private final AtomicInteger txSeq = new AtomicInteger();
    private final SecureRandom rnd = new SecureRandom();

    private ServerSocket server;
    private DatagramSocket udp, disc;
    private volatile boolean running;
    private volatile Guest guest;
    private volatile int peerPing = -1;

    public LanHost(String hostName, LanListener listener) {
        this(hostName, Proto.GAME_PORT, Proto.DISCOVERY_PORT, listener);
    }

    public LanHost(String hostName, int port, int discoveryPort, LanListener listener) {
        this.hostName = hostName;
        this.port = port;
        this.discoveryPort = discoveryPort;
        this.L = listener;
    }

    public void start() throws IOException {
        server = new ServerSocket();
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(port));
        udp = new DatagramSocket(null);
        udp.setReuseAddress(true);
        udp.bind(new InetSocketAddress(port));
        try {
            disc = new DatagramSocket(null);
            disc.setReuseAddress(true);
            disc.bind(new InetSocketAddress(discoveryPort));
            disc.setBroadcast(true);
        } catch (IOException e) { // discovery is optional, IP connect still works
            Wire.closeQuiet(disc);
            disc = null;
        }
        running = true;
        thread("lan-accept", this::acceptLoop);
        thread("lan-udp", this::udpLoop);
        if (disc != null) thread("lan-disc", this::discLoop);
        thread("lan-watch", this::watchdog);
        L.onState(State.HOSTING, NetUtil.bestLocalIp() + ":" + port);
    }

    public void stop() {
        running = false;
        Guest g = guest;
        if (g != null && g.connected) {
            try { Wire.write(g.out, Proto.BYE, null); } catch (IOException ignored) {}
            Wire.closeQuiet(g.sock);
        }
        Wire.closeQuiet(server);
        if (udp != null) udp.close();
        if (disc != null) disc.close();
        guest = null;
        L.onState(State.IDLE, "stopped");
    }

    public boolean hasPeer() { Guest g = guest; return g != null && g.connected; }
    public int getPeerPing() { return peerPing; }
    public int getPort() { return port; }

    public void sendReliable(int type, byte[] data) {
        if (type < Proto.USER) throw new IllegalArgumentException("type must be >= " + Proto.USER);
        Guest g = guest;
        if (g == null || !g.connected) return;
        try { Wire.write(g.out, type, data); } catch (IOException e) { Wire.closeQuiet(g.sock); }
    }

    public void sendFast(int type, byte[] data) {
        if (type < Proto.USER) throw new IllegalArgumentException("type must be >= " + Proto.USER);
        Guest g = guest;
        if (g == null) return;
        InetSocketAddress a = g.udpAddr;
        if (a == null) return;
        int n = data == null ? 0 : data.length;
        ByteBuffer b = ByteBuffer.allocate(Proto.UDP_HEADER + n);
        b.put(Proto.UDP_MAGIC).putLong(g.token).put((byte) type).putInt(txSeq.incrementAndGet());
        if (n > 0) b.put(data);
        try { udp.send(new DatagramPacket(b.array(), b.position(), a)); } catch (IOException ignored) {}
    }

    // ---------------------------------------------------------------- loops

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = server.accept();
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);
                thread("lan-peer", () -> handle(s));
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void handle(Socket s) {
        Guest g = null;
        boolean bye = false;
        try {
            s.setSoTimeout(5000);
            DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
            DataOutputStream out = new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));
            Wire.Frame f = Wire.read(in);
            if (f.type != Proto.HELLO) throw new IOException("expected HELLO");
            DataInputStream p = new DataInputStream(new ByteArrayInputStream(f.data));
            int ver = p.readInt();
            long token = p.readLong();
            String name = p.readUTF();
            if (ver != Proto.VERSION) { reject(out, "version"); return; }

            boolean resumed = false;
            synchronized (lock) {
                Guest cur = guest;
                long now = System.currentTimeMillis();
                if (cur != null && token != 0 && cur.token == token) {
                    resumed = true;
                    Socket old = cur.sock;
                    g = cur;
                    g.sock = s;
                    g.out = out;
                    Wire.closeQuiet(old);
                } else if (cur != null && (cur.connected || now - cur.lostAt < Proto.GRACE_MS)) {
                    reject(out, "full");
                    return;
                } else {
                    g = new Guest();
                    g.token = newToken();
                    g.name = name;
                    g.sock = s;
                    g.out = out;
                    guest = g;
                }
                g.connected = true;
                g.lastRx = now;
            }
            ByteBuffer w = ByteBuffer.allocate(12);
            w.putLong(g.token).putInt(1);
            Wire.write(out, Proto.WELCOME, w.array());
            s.setSoTimeout(0);
            L.onPeer(resumed ? LanListener.Peer.RESUMED : LanListener.Peer.JOINED, g.name);
            L.onState(State.CONNECTED, g.name);

            while (running) {
                Wire.Frame fr = Wire.read(in);
                g.lastRx = System.currentTimeMillis();
                if (fr.type == Proto.HEARTBEAT) {
                    if (fr.data.length >= 4) {
                        peerPing = ByteBuffer.wrap(fr.data).getInt();
                        L.onPing(peerPing);
                    }
                    Wire.write(g.out, Proto.HEARTBEAT, null);
                } else if (fr.type == Proto.BYE) {
                    bye = true;
                    break;
                } else if (fr.type >= Proto.USER) {
                    L.onReliable(fr.type, fr.data);
                }
            }
        } catch (IOException ignored) {
        } finally {
            Wire.closeQuiet(s);
            if (g != null) guestSocketEnded(g, s, bye);
        }
    }

    private void guestSocketEnded(Guest g, Socket s, boolean bye) {
        synchronized (lock) {
            if (g.sock != s) return; // replaced by a resumed connection
            g.connected = false;
            g.lostAt = System.currentTimeMillis();
            if (bye) guest = null;
        }
        if (running) L.onPeer(bye ? LanListener.Peer.LEFT : LanListener.Peer.LOST, g.name);
    }

    private void udpLoop() {
        byte[] buf = new byte[2048];
        DatagramPacket dp = new DatagramPacket(buf, buf.length);
        while (running) {
            try {
                dp.setLength(buf.length);
                udp.receive(dp);
                if (dp.getLength() < Proto.UDP_HEADER) continue;
                ByteBuffer b = ByteBuffer.wrap(buf, 0, dp.getLength());
                if (b.get() != Proto.UDP_MAGIC) continue;
                long token = b.getLong();
                int type = b.get() & 0xFF;
                int seq = b.getInt();
                Guest g = guest;
                if (g == null || g.token != token) continue;
                g.udpAddr = new InetSocketAddress(dp.getAddress(), dp.getPort());
                if (type == Proto.U_PING && b.remaining() >= 8) {
                    long ts = b.getLong();
                    ByteBuffer r = ByteBuffer.allocate(Proto.UDP_HEADER + 16);
                    r.put(Proto.UDP_MAGIC).putLong(token).put((byte) Proto.U_PONG).putInt(0);
                    r.putLong(ts).putLong(System.currentTimeMillis());
                    udp.send(new DatagramPacket(r.array(), r.position(), dp.getSocketAddress()));
                } else if (type >= Proto.USER && g.accept(seq)) {
                    byte[] d = new byte[b.remaining()];
                    b.get(d);
                    L.onFast(type, seq, d);
                }
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void discLoop() {
        byte[] buf = new byte[256];
        DatagramPacket dp = new DatagramPacket(buf, buf.length);
        while (running) {
            try {
                dp.setLength(buf.length);
                disc.receive(dp);
                if (dp.getLength() < Proto.Q_MAGIC.length) continue;
                boolean ok = true;
                for (int i = 0; i < Proto.Q_MAGIC.length; i++) if (buf[i] != Proto.Q_MAGIC[i]) ok = false;
                if (!ok) continue;
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                DataOutputStream d = new DataOutputStream(bo);
                d.write(Proto.R_MAGIC);
                d.writeByte(Proto.VERSION);
                d.writeUTF(hostName);
                d.writeByte(hasPeer() ? 2 : 1);
                d.writeByte(2);
                d.writeInt(port);
                byte[] r = bo.toByteArray();
                disc.send(new DatagramPacket(r, r.length, dp.getSocketAddress()));
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void watchdog() {
        while (running) {
            try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
            Guest g = guest;
            if (g == null) continue;
            long now = System.currentTimeMillis();
            if (g.connected && now - g.lastRx > Proto.TIMEOUT_MS) {
                Wire.closeQuiet(g.sock); // handler thread reports LOST
            } else if (!g.connected && now - g.lostAt > Proto.GRACE_MS) {
                synchronized (lock) { if (guest == g && !g.connected) guest = null; else continue; }
                L.onPeer(LanListener.Peer.LEFT, g.name);
            }
        }
    }

    // ---------------------------------------------------------------- utils

    private long newToken() {
        long t;
        do { t = rnd.nextLong(); } while (t == 0);
        return t;
    }

    private static void reject(DataOutputStream out, String why) throws IOException {
        Wire.write(out, Proto.REJECT, why.getBytes("UTF-8"));
    }

    private static void thread(String name, Runnable r) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        t.start();
    }
}
