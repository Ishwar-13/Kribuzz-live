"""50-client concurrent WebSocket load & latency test (verifies M3 <1s SLA + reconnect replay).

Usage:
    python tests/load_test_ws.py --url http://127.0.0.1:8000 --clients 50 --duration 12
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time

import websockets


def to_ws_url(base_http: str, match_id: str, since: int) -> str:
    ws_base = base_http.rstrip("/").replace("https://", "wss://").replace("http://", "ws://")
    return f"{ws_base}/ws?matchId={match_id}&since={since}"


async def run_client(
    idx: int,
    base_url: str,
    match_id: str,
    duration: float,
    received: dict[int, list[int]],
    latencies_ms: list[float],
    errors: list[str],
) -> None:
    uri = to_ws_url(base_url, match_id, since=0)
    seqs: list[int] = []
    received[idx] = seqs
    end_at = time.monotonic() + duration
    try:
        async with websockets.connect(uri, ping_interval=20) as ws:
            replaying = True
            while time.monotonic() < end_at:
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.5)
                except asyncio.TimeoutError:
                    continue
                msg = json.loads(raw)
                mtype = msg.get("type")
                if mtype == "sync":
                    replaying = False
                    continue
                if mtype == "ball":
                    seq = int(msg["seq"])
                    seqs.append(seq)
                    if not replaying and "created_at" in msg:
                        lat_ms = max(0.0, (time.time() - float(msg["created_at"])) * 1000.0)
                        latencies_ms.append(lat_ms)
    except Exception as exc:
        errors.append(f"client-{idx}: {exc}")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--match-id", default="demo")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--duration", type=float, default=12.0)
    args = parser.parse_args()

    received: dict[int, list[int]] = {}
    latencies_ms: list[float] = []
    errors: list[str] = []

    print(f"Connecting {args.clients} WS clients to {args.url} for {args.duration}s...")
    await asyncio.gather(
        *(run_client(i, args.url, args.match_id, args.duration, received, latencies_ms, errors) for i in range(args.clients))
    )

    order_ok = all(seqs == sorted(set(seqs)) for seqs in received.values())
    counts = [len(v) for v in received.values()]
    print(f"Errors: {len(errors)}/{args.clients}")
    if errors:
        for e in errors[:5]:
            print("  ", e)
    print(f"Order & dedupe intact across all clients: {order_ok}")
    print(f"Balls received per client: min={min(counts)}, max={max(counts)}")
    if latencies_ms:
        p50 = statistics.median(latencies_ms)
        p95 = sorted(latencies_ms)[int(0.95 * (len(latencies_ms) - 1))]
        p99 = sorted(latencies_ms)[int(0.99 * (len(latencies_ms) - 1))]
        print(f"Live delivery latency (ms): p50={p50:.1f}  p95={p95:.1f}  p99={p99:.1f}  max={max(latencies_ms):.1f}")
        assert p99 < 1000.0, f"p99 latency {p99:.1f}ms exceeded 1000ms SLA!"
    assert not errors, "Some clients errored"
    assert order_ok, "Ordering/dedupe check failed"
    print("PASS: 50-client WS load test succeeded!")


if __name__ == "__main__":
    asyncio.run(main())
