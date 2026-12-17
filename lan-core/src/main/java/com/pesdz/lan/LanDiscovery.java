package com.pesdz.lan;

import java.io.*;
import java.net.*;
import java.util.*;

/** Finds rooms on the local network with UDP broadcast. */
public final class LanDiscovery {
    public static final class HostInfo {
        public String name, ip;
        public int port, players, max, pingMs;
        @Override public String toString() { return name + " " + ip + ":" + port; }
    }

    public interface Callback {
        void onFound(HostInfo host);
        void onDone();
    }

    private volatile boolean stop;
    private final List<String> extraTargets = new ArrayList<>();
    private DatagramSocket sock;

    /** Extra unicast/broadcast target (tests, or a known IP). */
    public LanDiscovery addTarget(String ip) { extraTargets.add(ip); return this; }

    public void start(final int discoveryPort, final int durationMs, final Callback cb) {
        stop = false;
        Thread t = new Thread(() -> run(discoveryPort, durationMs, cb), "lan-scan");
        t.setDaemon(true);
        t.start();
    }

    public void stop() {
        stop = true;
        if (sock != null) sock.close();
    }

    private void run(int port, int durationMs, Callback cb) {
        Set<String> seen = new HashSet<>();
        try {
            sock = new DatagramSocket();
            sock.setBroadcast(true);
            sock.setSoTimeout(200);
            List<InetAddress> targets = new ArrayList<>(NetUtil.broadcastAddresses());
            try { targets.add(InetAddress.getByName("255.255.255.255")); } catch (UnknownHostException ignored) {}
            for (String s : extraTargets) {
                try { targets.add(InetAddress.getByName(s)); } catch (UnknownHostException ignored) {}
            }
            long end = System.currentTimeMillis() + durationMs;
            long sentAt = 0, nextSend = 0;
            byte[] buf = new byte[256];
            DatagramPacket dp = new DatagramPacket(buf, buf.length);
            while (!stop && System.currentTimeMillis() < end) {
                long now = System.currentTimeMillis();
                if (now >= nextSend) {
                    for (InetAddress a : targets) {
                        try { sock.send(new DatagramPacket(Proto.Q_MAGIC, Proto.Q_MAGIC.length, a, port)); }
                        catch (IOException ignored) {}
                    }
                    sentAt = now;
                    nextSend = now + 600;
                }
                try {
                    dp.setLength(buf.length);
                    sock.receive(dp);
                } catch (SocketTimeoutException e) { continue; }
                HostInfo h = parse(buf, dp.getLength(), dp.getAddress().getHostAddress());
                if (h == null) continue;
                h.pingMs = (int) Math.max(1, System.currentTimeMillis() - sentAt);
                if (seen.add(h.ip + ":" + h.port)) cb.onFound(h);
            }
        } catch (IOException ignored) {
        } finally {
            if (sock != null) sock.close();
            cb.onDone();
        }
    }

    private static HostInfo parse(byte[] b, int len, String ip) {
        try {
            if (len < Proto.R_MAGIC.length) return null;
            for (int i = 0; i < Proto.R_MAGIC.length; i++) if (b[i] != Proto.R_MAGIC[i]) return null;
            DataInputStream d = new DataInputStream(new ByteArrayInputStream(b, Proto.R_MAGIC.length,
                    len - Proto.R_MAGIC.length));
            if (d.readUnsignedByte() != Proto.VERSION) return null;
            HostInfo h = new HostInfo();
            h.name = d.readUTF();
            h.players = d.readUnsignedByte();
            h.max = d.readUnsignedByte();
            h.port = d.readInt();
            h.ip = ip;
            return h;
        } catch (IOException e) { return null; }
    }
}
