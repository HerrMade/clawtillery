using UnrealBuildTool;

public class ClawtilleryUEEditorTarget : TargetRules
{
    public ClawtilleryUEEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("ClawtilleryUE");
    }
}
