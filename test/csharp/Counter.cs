// The smallest extension in C#: count to three by ones or twos, and four is too many.
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Newtonsoft.Json.Linq;
using Proofbook;

static class Counter
{
    static readonly Dictionary<string, int> Games = new Dictionary<string, int>();
    static int next;

    static string Keep(int at) { var id = "g" + ++next; Games[id] = at; return id; }
    static int At(JObject p) => Games.TryGetValue((string)p["session"], out var at) ? at : throw new Refused("no session");
    static JObject State(int at) => new JObject
    {
        ["hash"] = at.ToString(), ["holds"] = at == 2 ? new JArray("two") : new JArray(),
        ["outcome"] = at == 3 ? "win" : at > 3 ? "lose" : null,
    };

    static void Main()
    {
        using var server = new Server();
        server
            .On("hello", _ => new JObject { ["protocol"] = Server.Protocol, ["name"] = "counter-csharp", ["version"] = "1.0.0" })
            .On("subjects", _ => new JArray(new JObject { ["kind"] = "level", ["name"] = "three", ["drivers"] = new JArray("solver", "random"), ["states"] = new JArray("two") }))
            .On("start", p => (string)p["subject"] == "level:three" ? new JObject { ["session"] = Keep(0), ["state"] = State(0) } : throw new Refused("no such subject"))
            .On("inputs", p => new JObject { ["inputs"] = At(p) < 3 ? new JArray(1, 2) : new JArray() })
            .On("apply", p =>
            {
                var at = At(p);
                if (p["input"].Type != JTokenType.Integer || at >= 3 || !new[] { 1, 2 }.Contains((int)p["input"])) throw new Refused("count by one or two");
                Games[(string)p["session"]] = at + (int)p["input"];
                return new JObject { ["state"] = State(At(p)) };
            })
            .On("copy", p => new JObject { ["session"] = Keep(At(p)) })
            .On("end", p => { Games.Remove((string)p["session"]); return null; });
        while (server.Running) { server.Poll(); Thread.Sleep(1); }
    }
}
