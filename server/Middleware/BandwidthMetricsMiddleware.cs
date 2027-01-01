using System.Collections.Concurrent;
using System.Diagnostics;
using Microsoft.AspNetCore.Routing;

namespace WeldingThozhilalarSangam.Api.Middleware;

// Route templates are used deliberately: URLs and bodies can contain member information.
public sealed class BandwidthMetricsMiddleware(RequestDelegate next, ILogger<BandwidthMetricsMiddleware> logger)
{
    private static readonly ConcurrentDictionary<(string Method, string Route, int Status, string Encoding), Bucket> Buckets = new();

    public async Task InvokeAsync(HttpContext context)
    {
        var original = context.Response.Body;
        using var wire = new CountingWriteStream(original);
        context.Response.Body = wire;
        var timer = Stopwatch.StartNew();
        try { await next(context); }
        finally
        {
            timer.Stop();
            context.Response.Body = original;
            var route = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
            var encoding = context.Response.Headers.ContentEncoding.ToString();
            if (string.IsNullOrEmpty(encoding)) encoding = "identity";
            var rawBytes = context.Items.TryGetValue("WtsUncompressedBytes", out var value) && value is long count
                ? count : wire.BytesWritten;
            var bucket = Buckets.GetOrAdd((context.Request.Method, route, context.Response.StatusCode, encoding), _ => new Bucket());
            var requests = Interlocked.Increment(ref bucket.Requests);
            Interlocked.Add(ref bucket.UncompressedBytes, rawBytes);
            Interlocked.Add(ref bucket.WireBytes, wire.BytesWritten);
            Interlocked.Add(ref bucket.DurationMs, timer.ElapsedMilliseconds);
            if (requests % 25 == 0)
                logger.LogInformation("Bandwidth {Method} {Route} status={Status} encoding={Encoding} requests={Requests} rawBytes={RawBytes} wireBytes={WireBytes} totalDurationMs={DurationMs}",
                    context.Request.Method, route, context.Response.StatusCode, encoding, requests,
                    Interlocked.Read(ref bucket.UncompressedBytes), Interlocked.Read(ref bucket.WireBytes),
                    Interlocked.Read(ref bucket.DurationMs));
        }
    }

    private sealed class Bucket
    {
        public long Requests;
        public long UncompressedBytes;
        public long WireBytes;
        public long DurationMs;
    }
}

public sealed class UncompressedSizeMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var original = context.Response.Body;
        using var raw = new CountingWriteStream(original);
        context.Response.Body = raw;
        try { await next(context); }
        finally
        {
            context.Items["WtsUncompressedBytes"] = raw.BytesWritten;
            context.Response.Body = original;
        }
    }
}

internal sealed class CountingWriteStream(Stream inner) : Stream
{
    public long BytesWritten { get; private set; }
    public override bool CanRead => false;
    public override bool CanSeek => false;
    public override bool CanWrite => true;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override void Flush() => inner.Flush();
    public override Task FlushAsync(CancellationToken cancellationToken) => inner.FlushAsync(cancellationToken);
    public override void Write(byte[] buffer, int offset, int count)
    {
        inner.Write(buffer, offset, count);
        BytesWritten += count;
    }
    public override void Write(ReadOnlySpan<byte> buffer)
    {
        inner.Write(buffer);
        BytesWritten += buffer.Length;
    }
    public override async Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
    {
        await inner.WriteAsync(buffer, offset, count, cancellationToken);
        BytesWritten += count;
    }
    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        await inner.WriteAsync(buffer, cancellationToken);
        BytesWritten += buffer.Length;
    }
    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
}
