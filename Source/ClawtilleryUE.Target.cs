using UnrealBuildTool;

public class ClawtilleryUETarget : TargetRules
{
    public ClawtilleryUETarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("ClawtilleryUE");
    }
}
