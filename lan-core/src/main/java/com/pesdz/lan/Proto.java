package com.pesdz.lan;

/** Constants shared by host and client. */
public final class Proto {
    private Proto() {}

    public static final int VERSION = 1;
    public static final int DISCOVERY_PORT = 47555; // UDP, room discovery
    public static final int GAME_PORT = 47556;      // TCP (reliable) + UDP (fast), same number

    // TCP control types (1..31). Game types must be >= USER.
    public static final int HELLO = 1, WELCOME = 2, REJECT = 3, HEARTBEAT = 4, BYE = 5;
    public static final int USER = 32;

    // UDP types
    public static final int U_PING = 2, U_PONG = 3;
    public static final byte UDP_MAGIC = 0x55;
    public static final int UDP_HEADER = 14; // magic(1) token(8) type(1) seq(4)

    public static final long TIMEOUT_MS = 6000;     // no traffic -> link considered dead
    public static final long GRACE_MS = 30000;      // time the match slot is kept for reconnect
    public static final int MAX_FRAME = 1 << 16;

    public static final byte[] Q_MAGIC = {'P', 'E', 'S', 'D', 'Z', '?'};
    public static final byte[] R_MAGIC = {'P', 'E', 'S', 'D', 'Z', '!'};
}
