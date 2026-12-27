// Compiled with ClawGuard.cs into a separate test exe. No CLI calls, no changes
// to the Windows profile, no trust in live data from an existing tailnet.
using System;
using System.Collections.Generic;
using System.Threading;

namespace Clawtillery
{
    static class GuardTests
    {
        const string Host = "room.example.ts.net";
        const string Service = Host + ":8443";
        const string Target = "http://127.0.0.1:53217";
        const string PortCap = "https://tailscale.com/cap/funnel-ports?ports=";
        static int tests;

        static void Check(bool success, string label)
        {
            if (!success) throw new Exception("ClawGuard: " + label);
            ++tests;
        }

        static Dictionary<string, object> Status(string ports)
        {
            return new Dictionary<string, object> {
                {"BackendState", "Running"},
                {"Self", new Dictionary<string, object> {
                    {"Online", true}, {"DNSName", Host + "."},
                    {"CapMap", new Dictionary<string, object> {
                        {"https", null}, {"funnel", null}, {PortCap + ports, null}
                    }}
                }}
            };
        }

        static void Deny(string label, Action<Dictionary<string, object>> change)
        {
            var status = Status("443,8443,10000");
            change(status);
            try { Tailscale.FunnelName(status, 8443); }
            catch (GuardException e) { Check(!e.Message.Contains(Host), label); return; }
            throw new Exception("Should refuse: " + label);
        }

        static Dictionary<string, object> Self(Dictionary<string, object> s)
        {
            return (Dictionary<string, object>)s["Self"];
        }

        static Dictionary<string, object> Caps(Dictionary<string, object> s)
        {
            return (Dictionary<string, object>)Self(s)["CapMap"];
        }

        static bool Active(string value)
        {
            EventWaitHandle active;
            if (!EventWaitHandle.TryOpenExisting(@"Local\Clawtillery.Internet.Hosting.v1." + value, out active))
                return false;
            using (active) return active.WaitOne(0);
        }

        static int Main()
        {
            string value = Guid.NewGuid().ToString("N");
            Check(!Active(value), "no room before ready");
            using (var hosting = ShieldGuard.MarkHosting(value))
            {
                Check(Active(value), "another client on this PC can see a live host");
                Check(!Active(Guid.NewGuid().ToString("N")), "room marker has to match");
            }
            Check(!Active(value), "pending warning restored as soon as the room closes");
            Check(Tailscale.FunnelName(Status("443,8443,10000"),8443)==Host,"normal");
            Check(Tailscale.FunnelName(Status("443%2C8443"),8443)==Host,"encoded list");
            Check(Tailscale.FunnelName(Status("8400-8500"),8443)==Host,"range");
            Deny("stopped", s=>s["BackendState"]="Stopped");
            Deny("login", s=>s["BackendState"]="NeedsLogin");
            Deny("offline", s=>Self(s)["Online"]=false);
            Deny("unknown connectivity", s=>Self(s).Remove("Online"));
            Deny("missing record", s=>s.Remove("Self"));
            Deny("wrong domain", s=>Self(s)["DNSName"]="room.example.invalid.");
            Deny("HTTPS missing", s=>Caps(s).Remove("https"));
            Deny("Funnel missing", s=>Caps(s).Remove("funnel"));
            Deny("wrong port", s=>Self(s)["CapMap"]=Caps(Status("443,8444")));
            const string share = "{\"Foreground\":{\"test\":{\"TCP\":{\"8443\":{\"HTTPS\":true}},\"AllowFunnel\":{\"room.example.ts.net:8443\":true},\"Web\":{\"room.example.ts.net:8443\":{\"Handlers\":{\"/\":{\"Proxy\":\"http://127.0.0.1:53217\"}}}}}}}";
            Check(Tailscale.Matches(Tailscale.Parse(share),Service,Target),"correct foreground route");
            Check(!Tailscale.Matches(Tailscale.Parse(share),Service,Target+"1"),"wrong port target");
            Check(!Tailscale.Matches(Tailscale.Parse(share),Host+":443",Target),"wrong public port");
            Check(!Tailscale.Matches(Tailscale.Parse(share.Replace("true","false")),Service,Target),"private route");
            Check(!Tailscale.Matches(Tailscale.Parse("{}"),Service,Target),"empty serve config");
            Console.WriteLine("ClawGuard: {0} offline checks passed", tests);
            return 0;
        }
    }
}
