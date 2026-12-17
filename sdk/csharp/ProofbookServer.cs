// Serves a Proofbook extension written in C#: in Unity, Godot's .NET build, or a program of its own.
// Needs Newtonsoft.Json (in Unity, the package com.unity.nuget.newtonsoft-json).
//
// The core starts the program and names a port and a token in the environment ("transport": "socket" in
// proofbook.config.json). Calls arrive on a thread of their own and wait in a queue. Poll() answers them on the thread
// that calls it, so an engine's objects are touched only on its main thread: call it once a frame, or in a loop.

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using Newtonsoft.Json.Linq;

namespace Proofbook
{
    /// <summary>The subject is not known, the input is not allowed, the state cannot be reached.</summary>
    public sealed class Refused : Exception { public Refused(string message) : base(message) { } }

    public sealed class Server : IDisposable
    {
        public const int Protocol = 1;
        readonly Dictionary<string, Func<JObject, JToken>> methods = new Dictionary<string, Func<JObject, JToken>>();
        readonly ConcurrentQueue<string> calls = new ConcurrentQueue<string>();
        readonly TcpClient client;
        readonly StreamWriter writer;
        volatile bool closed;

        /// <summary>True until the core has said shutdown, or gone.</summary>
        public bool Running { get; private set; } = true;

        /// <summary>True when the core started this program, so an ordinary launch of the product stays ordinary.</summary>
        public static bool Asked => Environment.GetEnvironmentVariable("PROOFBOOK_PORT") != null;

        public Server()
        {
            client = new TcpClient("127.0.0.1", int.Parse(Environment.GetEnvironmentVariable("PROOFBOOK_PORT")));
            var stream = client.GetStream();
            var utf8 = new UTF8Encoding(false);
            writer = new StreamWriter(stream, utf8) { AutoFlush = true, NewLine = "\n" };
            writer.WriteLine(new JObject { ["token"] = Environment.GetEnvironmentVariable("PROOFBOOK_TOKEN") }.ToString(Newtonsoft.Json.Formatting.None));
            var reader = new StreamReader(stream, utf8);
            new Thread(() =>
            {
                try { for (string line; (line = reader.ReadLine()) != null;) if (line.Length > 0) calls.Enqueue(line); }
                catch (IOException) { }
                closed = true;
            }) { IsBackground = true }.Start();
        }

        /// <summary>Names what answers a method of the protocol (docs/protocol.md).</summary>
        public Server On(string method, Func<JObject, JToken> answer) { methods[method] = answer; return this; }

        /// <summary>Answers every call that is waiting.</summary>
        public void Poll()
        {
            while (calls.TryDequeue(out var line))
            {
                var call = JObject.Parse(line);
                var method = (string)call["method"];
                var reply = new JObject { ["id"] = call["id"] };
                try
                {
                    if (methods.TryGetValue(method, out var answer)) reply["result"] = answer((JObject)call["params"] ?? new JObject());
                    else if (method == "shutdown") reply["result"] = null;
                    else reply["error"] = Error("no-method", "no method " + method);
                }
                catch (Refused e) { reply["error"] = Error("refused", e.Message); }
                catch (Exception e) { reply["error"] = Error("crash", e.GetType().Name + ": " + e.Message); }
                writer.WriteLine(reply.ToString(Newtonsoft.Json.Formatting.None));
                if (method == "shutdown") Running = false;
            }
            if (closed && calls.IsEmpty) Running = false;
        }

        static JObject Error(string code, string message) => new JObject { ["code"] = code, ["message"] = message };

        public void Dispose() { client.Close(); }
    }
}
