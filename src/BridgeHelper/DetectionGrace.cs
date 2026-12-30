// Pure state machine for wallpaper-source probing. A single missed probe must not drop the
// backdrop, and a sustained failure must pause probing so Wallpaper Engine's GUI client is not
// launched on every poll. No I/O; exercised by `--self-test`.
internal sealed class DetectionGrace {
    private readonly int allowedFailures;
    private readonly TimeSpan lockout;
    private string? lastGood;
    private int failures;
    private DateTimeOffset pausedUntil = DateTimeOffset.MinValue;

    public DetectionGrace(int allowedFailures, TimeSpan lockout) {
        this.allowedFailures = allowedFailures;
        this.lockout = lockout;
    }

    // True while probing is paused after a sustained failure.
    public bool InLockout(DateTimeOffset now) => lastGood is null && now < pausedUntil;

    public string Success(string source) {
        lastGood = source;
        failures = 0;
        pausedUntil = DateTimeOffset.MinValue;
        return source;
    }

    // Returns the last good source while within the allowed number of consecutive failures;
    // otherwise null, and probing pauses for the lockout period.
    public string? Failure(DateTimeOffset now) {
        failures++;
        if (lastGood is not null && failures <= allowedFailures) return lastGood;
        lastGood = null;
        failures = 0;
        pausedUntil = now + lockout;
        return null;
    }

    public void Reset() {
        lastGood = null;
        failures = 0;
        pausedUntil = DateTimeOffset.MinValue;
    }
}
