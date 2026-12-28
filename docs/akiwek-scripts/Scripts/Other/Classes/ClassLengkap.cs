/*
name: Class Lengkap (All Free Obtainable Classes)
description: Master automation script untuk mendapatkan seluruh class gratis (Free-to-Play / non-member / non-AC) di AdventureQuest Worlds. Dilengkapi sistem pemilih kategori (Starter, Rep 10, Dailies, Seasonal, Endgame God Tier, Legion, Member) dan pemilih target spesifik.
tags: class, classes, all classes, lengkap, free, f2p, reputation, daily, seasonal, endgame, void highlord, legion revenant, archmage, dragon of time, archpaladin, lord of order, stonecrusher, vampire lord
*/

#region includes
//cs_include Scripts/CoreBots.cs
//cs_include Scripts/CoreFarms.cs
//cs_include Scripts/CoreDailies.cs
//cs_include Scripts/CoreStory.cs
//cs_include Scripts/CoreAdvanced.cs
//cs_include Scripts/Story/Glacera.cs
//cs_include Scripts/Dailies/Cryomancer.cs
//cs_include Scripts/Other/Classes/Daily-Classes/BlazeBinder.cs
//cs_include Scripts/Dailies/LordOfOrder.cs
//cs_include Scripts/Nation/CoreNation.cs
//cs_include Scripts/Hollowborn/CoreHollowborn.cs
//cs_include Scripts/Story/Nation/CitadelRuins.cs
//cs_include Scripts/Story/DragonFableOrigins.cs
//cs_include Scripts/Story/RavenlossSaga.cs
//cs_include Scripts/Other/Classes/REP-based/Arachnomancer.cs
//cs_include Scripts/Story/LordsofChaos/Core13LoC.cs
//cs_include Scripts/Other/Classes/REP-based/Bard.cs
//cs_include Scripts/Other/Classes/REP-based/ChaosSlayer.cs
//cs_include Scripts/Other/Classes/REP-based/DarkbloodStormKing.cs
//cs_include Scripts/Other/Classes/REP-based/DeathKnight.cs
//cs_include Scripts/Other/Classes/REP-based/ElementalDracomancer.cs
//cs_include Scripts/Story/ThroneofDarkness/CoreToD.cs
//cs_include Scripts/Other/Classes/REP-based/EternalInversionist.cs
//cs_include Scripts/Other/Classes/REP-based/EvolvedShaman.cs
//cs_include Scripts/Other/Classes/REP-based/GlacialBerserker.cs
//cs_include Scripts/Other/Classes/REP-based/HorcEvader.cs
//cs_include Scripts/Other/Classes/REP-based/ImperialChunin.cs
//cs_include Scripts/Other/Classes/REP-based/Lycan.cs
//cs_include Scripts/Other/Classes/REP-based/MasterRanger.cs
//cs_include Scripts/Good/Paladin.cs
//cs_include Scripts/Other/Classes/REP-based/RoyalBattleMage.cs
//cs_include Scripts/Other/Classes/REP-based/Shaman.cs
//cs_include Scripts/Story/QueenofMonsters/Extra/BrightOak.cs
//cs_include Scripts/Other/Classes/REP-based/StoneCrusher.cs
//cs_include Scripts/Other/Classes/REP-based/ThiefOfHours.cs
//cs_include Scripts/Other/Classes/REP-based/TrollSpellsmith.cs
//cs_include Scripts/Other/Classes/REP-based/BeastMaster[Mem].cs
//cs_include Scripts/Other/Classes/REP-based/UndeadSlayer[Mem].cs
//cs_include Scripts/Evil/DoomKnight[Mem].cs
//cs_include Scripts/Nation/Various/DragonBlade[mem].cs
//cs_include Scripts/Other/Classes/LegionDoomKnight[Mem].cs
//cs_include Scripts/Other/Classes/Curio-Classes/LegendaryElementalWarrior[mem].cs
//cs_include Scripts/Other/Classes/Members-CLasses/Acolyte[Mem].cs
//cs_include Scripts/Other/Classes/Members-CLasses/AlphaOmega[Mem].cs
//cs_include Scripts/Story/Safiria[Member].cs
//cs_include Scripts/Other/MergeShops/BloodAncientMerge.cs
//cs_include Scripts/Other/Classes/Members-CLasses/BloodAncient[Mem].cs
//cs_include Scripts/Other/Classes/Members-CLasses/BloodTitan[Mem].cs
//cs_include Scripts/Other/MergeShops/BloodTitanMerge[mem].cs
//cs_include Scripts/Other/Classes/Members-CLasses/ChronoAssassin[Mem].cs
//cs_include Scripts/Other/MergeShops/DeathPitArenaRepMerge.cs
//cs_include Scripts/Other/Classes/Members-CLasses/DrakelWarlord[Mem].cs
//cs_include Scripts/Other/Classes/Members-CLasses/Renegade[Mem].cs
//cs_include Scripts/Seasonal/BlackFriday/ShadowDragonShinobiMerge.cs
//cs_include Scripts/Seasonal/BlackFriday/ShadowDragonShinobi.cs
//cs_include Scripts/Seasonal/Frostvale/Story/CoreFrostvale.cs
//cs_include Scripts/Seasonal/Frostvale/FrostvalBarbarian.cs
//cs_include Scripts/Seasonal/Frostvale/NorthlandsMonk.cs
//cs_include Scripts/Seasonal/LuckyDay/LuckyDayShamrockFairMerge.cs
//cs_include Scripts/Seasonal/LuckyDay/EvolvedLeprechaun.cs
//cs_include Scripts/Seasonal/StaffBirthdays/DageTheEvil/CoreDageBirthday.cs
//cs_include Scripts/Seasonal/StaffBirthdays/DageTheEvil/DarkBirthdayTokenMerge.cs
//cs_include Scripts/Seasonal/StaffBirthdays/DageTheEvil/ExaltedHarbinger.cs
//cs_include Scripts/Seasonal/MayThe4th/DarkLord.cs
//cs_include Scripts/Seasonal/MayThe4th/MurderMoonStory.cs
//cs_include Scripts/Seasonal/MayThe4th/MurderMoonMerge.cs
//cs_include Scripts/Seasonal/Mogloween/PumpkinLord(Class).cs
//cs_include Scripts/Seasonal/Mogloween/VampireLord(Class).cs
//cs_include Scripts/Legion/LegionMaterials/SoulSand.cs
//cs_include Scripts/Legion/Various/LegionBonfire.cs
//cs_include Scripts/Seasonal/StaffBirthdays/DageTheEvil/LegionSwordMasterAssassin.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/BlazeBeardStory.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/MergeShops/BlazeBeardMerge.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/AlphaPirate.cs
//cs_include Scripts/Story/Legion/AtlasFalls.cs
//cs_include Scripts/Story/Legion/AtlasPromenade.cs
//cs_include Scripts/Story/Legion/AtlasKingdom.cs
//cs_include Scripts/Legion/MergeShops/AtlasFallsGearMerge.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/PirateClass.cs
//cs_include Scripts/Story/Legion/SevenCircles(War).cs
//cs_include Scripts/Story/DarkCarnax.cs
//cs_include Scripts/Ultrasv3/ChallengeBosses/QueenIonav3.cs
//cs_include Scripts/Evil/VordredsArmor.cs
//cs_include Scripts/Other/Concerts/BattleConcert2023.cs
//cs_include Scripts/Other/Concerts/NeoMetalNecro.cs
//cs_include Scripts/Other/Concerts/DoomMetalNecro.cs
//cs_include Scripts/Other/Classes/DeathKnightLord[mem].cs
//cs_include Scripts/Other/Classes/KingsEcho.cs
//cs_include Scripts/Legion/LegionExcercise/LegionExercise3.cs
//cs_include Scripts/Legion/LegionExcercise/LegionExercise4.cs
//cs_include Scripts/Legion/MergeShops/UndeadLegionMerge.cs
//cs_include Scripts/Hollowborn/Materials/HollowSoul.cs
//cs_include Scripts/Legion/Various/ExaltedSoulCleaver.cs
//cs_include Scripts/Nation/Various/Archfiend.cs
//cs_include Scripts/Other/Classes/BloodSorceress.cs
//cs_include Scripts/Story/Yokai.cs
//cs_include Scripts/Other/Classes/DragonShinobi.cs
//cs_include Scripts/Story/Lair.cs
//cs_include Scripts/Other/Classes/Dragonslayer.cs
//cs_include Scripts/Other/Classes/DragonslayerGeneral.cs
//cs_include Scripts/Other/Classes/Enforcer.cs
//cs_include Scripts/Other/Classes/FrostSpiritReaver.cs
//cs_include Scripts/Other/Classes/GrimNecromancer[600kAC].cs
//cs_include Scripts/Other/Classes/HighSeasCommander[10y].cs
//cs_include Scripts/Other/Classes/LightMage.cs
//cs_include Scripts/Other/Classes/MechaJouster.cs
//cs_include Scripts/Other/Classes/Necromancer.cs
//cs_include Scripts/Other/Classes/ProtoSartorium.cs
//cs_include Scripts/Other/Classes/Rustbucket.cs
//cs_include Scripts/Other/Classes/ScarletSorceress.cs
//cs_include Scripts/Other/Classes/SkyChargedGrenadier[9yMem].cs
//cs_include Scripts/Other/Classes/Curio-Classes/AbyssalAngelsShadow.cs
//cs_include Scripts/Chaos/ChaosAvengerPreReqs.cs
//cs_include Scripts/Good/BLoD/CoreBLOD.cs
//cs_include Scripts/Story/BattleUnder.cs
//cs_include Scripts/Story/XansLair.cs
//cs_include Scripts/Good/ArchPaladin.cs
//cs_include Scripts/Legion/CoreLegion.cs
//cs_include Scripts/Legion/Revenant/CoreLR.cs
//cs_include Scripts/Legion/InfiniteLegionDarkCaster.cs
//cs_include Scripts/Story/Legion/SeraphicWar.cs
//cs_include Scripts/Story/ShadowsOfWar/CoreSoW.cs
//cs_include Scripts/Legion/SwordMaster.cs
//cs_include Scripts/Legion/YamiNoRonin/CoreYnR.cs
//cs_include Scripts/Nation/AssistingCragAndBamboozle[Mem].cs
//cs_include Scripts/Nation/VHL/CoreVHL.cs
//cs_include Scripts/Story/QueenofMonsters/CoreQOM.cs
//cs_include Scripts/ShadowsOfWar/CoreSoWMats.cs
//cs_include Scripts/Other/Classes/ArchMage/CoreArchMage.cs
//cs_include Scripts/Farm/BuyScrolls.cs
//cs_include Scripts/Story/Doomwood/CoreDoomwood.cs
//cs_include Scripts/Evil/SepulchuresOriginalHelm.cs
//cs_include Scripts/Evil/ADK.cs
//cs_include Scripts/Other/Weapons/ShadowReaperOfDoom.cs
//cs_include Scripts/Evil/SDKA/CoreSDKA.cs
//cs_include Scripts/Evil/NSoD/CoreNSOD.cs
//cs_include Scripts/Other/MergeShops/TerminaTempleMerge.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/DoomPirateStory.cs
//cs_include Scripts/Seasonal/TalkLikeaPirateDay/MergeShops/DoomPirateHaulMerge.cs
//cs_include Scripts/Other/Classes/VerusDoomKnight.cs
//cs_include Scripts/Other/Weapons/AvatarOfDeathsScythe.cs
//cs_include Scripts/Other/Weapons/GuardianOfSpiritsBlade.cs
//cs_include Scripts/Other/Weapons/LanceOfTime.cs
//cs_include Scripts/Other/Weapons/BurningBlade.cs
//cs_include Scripts/Other/Weapons/BurningBladeOfAbezeth.cs
//cs_include Scripts/Story/QueenofMonsters/Extra/CelestialArena.cs
//cs_include Scripts/Other/MergeShops/CelestialChampMerge.cs
//cs_include Scripts/Other/Classes/LightCaster.cs
//cs_include Scripts/Darkon/CoreDarkon.cs
//cs_include Scripts/Other/Weapons/GoldenBladeOfFate.cs
//cs_include Scripts/Other/Weapons/PinkBladeofDestruction.cs
//cs_include Scripts/Story/7DeadlyDragons/Core7DD.cs
//cs_include Scripts/Other/MysteriousEgg.cs
//cs_include Scripts/Story/Summer2015AdventureMap/CoreSummer.cs
//cs_include Scripts/Story/Borgars.cs
//cs_include Scripts/Story/ElegyofMadness(Darkon)/CoreAstravia.cs
//cs_include Scripts/Other/Classes/DragonOfTime.cs
//cs_include Scripts/Other/MergeShops/GooseMerge.cs
//cs_include Scripts/Story/ShadowsOfChaos/CoreSoC.cs
//cs_include Scripts/Other/MergeShops/BrightForestMerge.cs
//cs_include Scripts/Story/QueenofMonsters/Extra/InfernalArena.cs
//cs_include Scripts/Other/MergeShops/DoomLegacyMerge.cs
//cs_include Scripts/Other/MergeShops/CelestialChallengerMerge.cs
//cs_include Scripts/Other/MergeShops/SpoilsofLightMerge.cs
//cs_include Scripts/Seasonal/NewYear/ArchiveofTimeMerge.cs
//cs_include Scripts/Other/MergeShops/CrocriverMerge.cs
//cs_include Scripts/Other/MergeShops/SuperSlayinMerge.cs
//cs_include Scripts/Story/DreamPalace.cs
//cs_include Scripts/Other/MergeShops/DreampalaceMerge.cs
//cs_include Scripts/Other/MergeShops/BonecastleMerge.cs
//cs_include Scripts/Other/MergeShops/BonecastleTowerMerge.cs
//cs_include Scripts/Other/MergeShops/CelestialRealmMerge.cs
//cs_include Scripts/Other/MergeShops/3LittleWolvesHousesMerge.cs
//cs_include Scripts/Other/Various/Potions.cs
//cs_include Scripts/Story/CruxShip.cs
//cs_include Scripts/Seasonal/Mogloween/MoonlightKhopeshMerge.cs
//cs_include Scripts/Other/MergeShops/ThirdspellMerge.cs
//cs_include Scripts/Seasonal/Friday13th/MergeShops/ShadowMerge.cs
//cs_include Scripts/Darkon/MergeShops/ArcanaInvokerResourceMerge.cs
//cs_include Scripts/Seasonal/BlackFriday/ShadowofDoom/CoreShadowofDoom.cs
//cs_include Scripts/Story/FableForest.cs
//cs_include Scripts/Other/Classes/ArcanaInvoker[Non-Insignia].cs
//cs_include Scripts/Story/Nation/VoidRefuge.cs
//cs_include Scripts/Story/AgeOfRuin/CoreAOR.cs
//cs_include Scripts/Story/SepulchureSaga/CoreSepulchure.cs
//cs_include Scripts/Other/MergeShops/FelixsGildedGearMerge.cs
//cs_include Scripts/Other/MergeShops/LoughshineLootMerge.cs
//cs_include Scripts/Other/MergeShops/LiaTaraHillLootMerge.cs
//cs_include Scripts/Other/MergeShops/ColdThunderMerge.cs
//cs_include Scripts/Other/MergeShops/LothianTreasuryMerge.cs
//cs_include Scripts/Other/Classes/SovereignOfStorms.cs
//cs_include Scripts/Other/Classes/Sentinel.cs
//cs_include Scripts/Other/Classes/MartialArtist.cs
//cs_include Scripts/Other/Classes/NoClassClasses/NoHollowbornClass.cs
//cs_include Scripts/Story/Hollowborn/CoreHollowbornStory.cs
//cs_include Scripts/Hollowborn/HollowbornVindicator(NonInsignia).cs
//cs_include Scripts/Hollowborn/Materials/VindicatorBadge.cs
//cs_include Scripts/Hollowborn/Materials/DeathsPower.cs
//cs_include Scripts/Hollowborn/Materials/GraceOrb.cs
//cs_include Scripts/Hollowborn/Materials/GramielsEmblem.cs
//cs_include Scripts/Hollowborn/Materials/VindicatorCrest.cs
//cs_include Scripts/Seasonal/Friday13th/MergeShops/ColossalWaresMerge.cs
//cs_include Scripts/Farm/REP/GrimskullTrollingRep.cs
//cs_include Scripts/Prototypes/MoreSkullsBoss.cs
//cs_include Scripts/Other/Classes/Lich.cs
//cs_include Scripts/Chaos/DrakathsArmor.cs
//cs_include Scripts/Ultrasv3/Entwined Eclipse/CoreEngine.cs
//cs_include Scripts/Ultrasv3/Entwined Eclipse/CoreUltra.cs
//cs_include Scripts/Chaos/EternalDrakathSet.cs
//cs_include Scripts/Darkon/Various/PrinceDarkonsPoleaxePreReqs.cs
//cs_include Scripts/Enhancement/UnlockForgeEnhancements.cs
//cs_include Scripts/Good/GearOfAwe/ArmorOfAwe.cs
//cs_include Scripts/Good/GearOfAwe/Awescended.cs
//cs_include Scripts/Good/GearOfAwe/CoreAwe.cs
//cs_include Scripts/Good/GearOfAwe/HelmOfAwe.cs
//cs_include Scripts/Good/SilverExaltedPaladin.cs
//cs_include Scripts/Hollowborn/TradingandStuff(single).cs
//cs_include Scripts/Legion/HeadOfTheLegionBeast.cs
//cs_include Scripts/Nation/AFDL/NulgathDemandsWork.cs
//cs_include Scripts/Nation/AFDL/WillpowerExtraction.cs
//cs_include Scripts/Nation/EmpoweringItems.cs
//cs_include Scripts/Nation/MergeShops/DilligasMerge.cs
//cs_include Scripts/Nation/MergeShops/DirtlickersMerge.cs
//cs_include Scripts/Nation/MergeShops/NationMerge.cs
//cs_include Scripts/Nation/MergeShops/NulgathDiamondMerge.cs
//cs_include Scripts/Nation/MergeShops/VoidChasmMerge.cs
//cs_include Scripts/Nation/MergeShops/VoidRefugeMerge.cs
//cs_include Scripts/Nation/NationLoyaltyRewarded.cs
//cs_include Scripts/Nation/Various/ArchfiendDeathLord.cs
//cs_include Scripts/Nation/Various/GoldenHanzoVoid.cs
//cs_include Scripts/Nation/Various/JuggernautItems.cs
//cs_include Scripts/Nation/Various/PrimeFiendShard.cs
//cs_include Scripts/Nation/Various/PurifiedClaymoreOfDestiny.cs
//cs_include Scripts/Nation/Various/SwirlingTheAbyss.cs
//cs_include Scripts/Nation/Various/TarosManslayer.cs
//cs_include Scripts/Nation/Various/TheLeeryContract[Member].cs
//cs_include Scripts/Nation/Various/VoidPaladin.cs
//cs_include Scripts/Nation/Various/VoidSpartan.cs
//cs_include Scripts/Other/Armor/FireChampionsArmor.cs
//cs_include Scripts/Other/Armor/MalgorsArmorSet.cs
//cs_include Scripts/Other/ShadowDragonDefender.cs
//cs_include Scripts/Other/WarFuryEmblem.cs
//cs_include Scripts/Other/Weapons/FortitudeAndHubris.cs
//cs_include Scripts/Other/Weapons/VoidAvengerScythe.cs
//cs_include Scripts/Other/Weapons/WrathofNulgath.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/DeadLinesMerge.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/ManaCradleMerge.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/ShadowflameFinaleMerge.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/StreamwarMerge.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/TimekeepMerge.cs
//cs_include Scripts/ShadowsOfWar/MergeShops/WorldsCoreMerge.cs
//cs_include Scripts/Seasonal/StaffBirthdays/Nulgath/TempleDelve.cs
//cs_include Scripts/Seasonal/StaffBirthdays/Nulgath/TempleDelveMerge.cs
//cs_include Scripts/Seasonal/StaffBirthdays/Nulgath/TempleSiege.cs
//cs_include Scripts/Story/DjinnGate.cs
//cs_include Scripts/Story/DoomVault.cs
//cs_include Scripts/Story/DoomVaultB.cs
//cs_include Scripts/Story/J6Saga.cs
//cs_include Scripts/Story/Legion/DarkWarLegionandNation.cs
//cs_include Scripts/Story/Nation/Bamboozle.cs
//cs_include Scripts/Story/Nation/Fiendshard.cs
//cs_include Scripts/Story/Nation/Originul.cs
//cs_include Scripts/Story/Nation/VoidChasm.cs
//cs_include Scripts/Story/StarSinc.cs
//cs_include Scripts/Story/ThirdSpell.cs
//cs_include Scripts/Story/TitanAttack.cs
//cs_include Scripts/Story/TowerOfDoom.cs
//cs_include Scripts/Prototypes/Grimgaol.cs
//cs_include Scripts/Story/7DeadlyDragons/Extra/HatchTheEgg.cs
//cs_include Scripts/Other/MergeShops/InfernalArenaMerge.cs
//cs_include Scripts/Other/MergeShops/BocklinTreasuryMerge.cs
//cs_include Scripts/Other/MergeShops/BocklinArmoryMerge.cs
//cs_include Scripts/Story/Lynaria/CoreLynaria.cs
//cs_include Scripts/Other/MergeShops/BocklinGroveMerge.cs
//cs_include Scripts/Other/Classes/ScionofFlames.cs
//cs_include Scripts/Other/MergeShops/MagnumOpusMerge.cs
//cs_include Scripts/Other/MergeShops/CarcossaCanteenMerge.cs
//cs_include Scripts/Other/MergeShops/ForgeMalenoMerge.cs
//cs_include Scripts/Other/MergeShops/FortLumaForgeMerge.cs
//cs_include Scripts/Other/MergeShops/WarwickForestMerge.cs
//cs_include Scripts/Other/MergeShops/RemnantsofachampionMerge.cs
#endregion

using System;
using System.Collections.Generic;
using System.Linq;
using Akiwek.Core.Interfaces;
using Akiwek.Core.Models.Items;
using Akiwek.Core.Options;

public enum ClassFarmMode
{
    Semua_Class_Gratis_Otomatis,
    Kategori_Starter_dan_Gold,
    Kategori_Story_Drop_dan_Early,
    Kategori_Reputation_Classes,
    Kategori_Daily_Classes,
    Kategori_Seasonal_Free,
    Kategori_Endgame_Tier,
    Kategori_Legion_Classes,
    Kategori_Member_Classes,
    Pilih_Class_Spesifik
}

public enum SpecificClassTarget
{
    // Endgame & High Tier
    ArchPaladin,
    Dragon_of_Time,
    Void_Highlord,
    Yami_no_Ronin,
    ArchMage,
    Verus_DoomKnight,
    Arcana_Invoker,
    Chaos_Avenger,
    King_Echo,
    Sovereign_of_Storms,
    Hollowborn_Vindicator,
    Scion_of_Flames,
    Frost_SpiritReaver,
    Lich,

    // Support & Dailies
    Lord_of_Order,
    Blaze_Binder,
    The_Collector,
    Cryomancer,
    ShadowScythe_General,

    // Top Tier Farmers & Rep
    Vampire_Lord,
    Shaman,
    Evolved_Shaman,
    StoneCrusher,
    Master_Ranger,
    Eternal_Inversionist,
    Arachnomancer,
    Darkblood_StormKing,
    Elemental_Dracomancer,
    Glacial_Berserker,
    Horc_Evader,
    Imperial_Chunin,
    Lycan,
    Paladin,
    Royal_BattleMage,
    Thief_of_Hours,
    Troll_Spellsmith,
    Chaos_Slayer_Mystic,
    Chaos_Slayer_Berserker,
    Chaos_Slayer_Cleric,
    Chaos_Slayer_Thief,

    // Story, Drop & Early
    Blood_Sorceress,
    Scarlet_Sorceress,
    Necromancer,
    Dragonslayer,
    Dragonslayer_General,
    DragonSoul_Shinobi,
    Enforcer,
    Rustbucket,
    ProtoSartorium,
    Martial_Artist,
    MechaJouster,
    HighSeas_Commander,
    Doom_Metal_Necro,
    Neo_Metal_Necro,

    // Seasonal
    Alpha_Pirate,
    Pirate,
    Dark_Lord,
    Evolved_Leprechaun,
    Frostval_Barbarian,
    Northlands_Monk,
    Shadow_Dragon_Shinobi,
    Pumpkin_Lord,

    // Legion
    Legion_Revenant,
    SwordMaster,
    Infinite_Legion_Dark_Caster,
    Exalted_Harbinger,
    Legion_SwordMaster_Assassin,

    // Starter & Gold
    Warrior,
    Mage,
    Healer,
    Rogue,
    Ninja,
    Barber,
    Oracle
}

public class ClassLengkap
{
    #region Class stuffs
    private IScriptInterface Bot => IScriptInterface.Instance;
    private CoreBots Core => CoreBots.Instance;
    private static CoreAdvanced Adv
    {
        get => _Adv ??= new CoreAdvanced();
        set => _Adv = value;
    }
    private static CoreAdvanced _Adv;

    #region Dailies
    private static CoreDailies Daily
    {
        get => _Daily ??= new CoreDailies();
        set => _Daily = value;
    }
    private static CoreDailies _Daily;
    private static BlazeBinder BB
    {
        get => _BB ??= new BlazeBinder();
        set => _BB = value;
    }
    private static BlazeBinder _BB;
    private static Cryomancer Cryo
    {
        get => _Cryo ??= new Cryomancer();
        set => _Cryo = value;
    }
    private static Cryomancer _Cryo;
    private static LordOfOrder LOO
    {
        get => _LOO ??= new LordOfOrder();
        set => _LOO = value;
    }
    private static LordOfOrder _LOO;
    #endregion Dailies

    #region Rep
    private static Arachnomancer Arach
    {
        get => _Arach ??= new Arachnomancer();
        set => _Arach = value;
    }
    private static Arachnomancer _Arach;
    private static ChaosSlayer CS
    {
        get => _CS ??= new ChaosSlayer();
        set => _CS = value;
    }
    private static ChaosSlayer _CS;
    private static DarkbloodStormKing DBSK
    {
        get => _DBSK ??= new DarkbloodStormKing();
        set => _DBSK = value;
    }
    private static DarkbloodStormKing _DBSK;
    private static ElementalDracomancer ED
    {
        get => _ED ??= new ElementalDracomancer();
        set => _ED = value;
    }
    private static ElementalDracomancer _ED;
    private static EternalInversionist EI
    {
        get => _EI ??= new EternalInversionist();
        set => _EI = value;
    }
    private static EternalInversionist _EI;
    private static EvolvedShaman ES
    {
        get => _ES ??= new EvolvedShaman();
        set => _ES = value;
    }
    private static EvolvedShaman _ES;
    private static GlacialBerserker GB
    {
        get => _GB ??= new GlacialBerserker();
        set => _GB = value;
    }
    private static GlacialBerserker _GB;
    private static HorcEvader HE
    {
        get => _HE ??= new HorcEvader();
        set => _HE = value;
    }
    private static HorcEvader _HE;
    private static ImperialChunin IC
    {
        get => _IC ??= new ImperialChunin();
        set => _IC = value;
    }
    private static ImperialChunin _IC;
    private static Lycan Lycan
    {
        get => _Lycan ??= new Lycan();
        set => _Lycan = value;
    }
    private static Lycan _Lycan;
    private static MasterRanger MR
    {
        get => _MR ??= new MasterRanger();
        set => _MR = value;
    }
    private static MasterRanger _MR;
    private static Paladin Pal
    {
        get => _Pal ??= new Paladin();
        set => _Pal = value;
    }
    private static Paladin _Pal;
    private static RoyalBattleMage RBM
    {
        get => _RBM ??= new RoyalBattleMage();
        set => _RBM = value;
    }
    private static RoyalBattleMage _RBM;
    private static Shaman Shaman
    {
        get => _Shaman ??= new Shaman();
        set => _Shaman = value;
    }
    private static Shaman _Shaman;
    private static StoneCrusher SC
    {
        get => _SC ??= new StoneCrusher();
        set => _SC = value;
    }
    private static StoneCrusher _SC;
    private static ThiefOfHours TOH
    {
        get => _TOH ??= new ThiefOfHours();
        set => _TOH = value;
    }
    private static ThiefOfHours _TOH;
    private static TrollSpellsmith TS
    {
        get => _TS ??= new TrollSpellsmith();
        set => _TS = value;
    }
    private static TrollSpellsmith _TS;
    #endregion Rep

    #region Legion

    private static CoreLegion Legion
    {
        get => _Legion ??= new CoreLegion();
        set => _Legion = value;
    }
    private static CoreLegion _Legion;

    #endregion

    #region Member
    private static AlphaOmega AO
    {
        get => _AO ??= new AlphaOmega();
        set => _AO = value;
    }
    private static AlphaOmega _AO;
    private static DeathKnightLord DKL
    {
        get => _DKL ??= new DeathKnightLord();
        set => _DKL = value;
    }
    private static DeathKnightLord _DKL;
    private static Acolyte Acolyte
    {
        get => _Acolyte ??= new Acolyte();
        set => _Acolyte = value;
    }
    private static Acolyte _Acolyte;
    private static Bard Bard
    {
        get => _Bard ??= new Bard();
        set => _Bard = value;
    }
    private static Bard _Bard;
    private static BeastMaster BM
    {
        get => _BM ??= new BeastMaster();
        set => _BM = value;
    }
    private static BeastMaster _BM;
    private static BloodAncient BA
    {
        get => _BA ??= new BloodAncient();
        set => _BA = value;
    }
    private static BloodAncient _BA;
    private static BloodTitan BT
    {
        get => _BT ??= new BloodTitan();
        set => _BT = value;
    }
    private static BloodTitan _BT;
    private static ChronoAssassin CA
    {
        get => _CA ??= new ChronoAssassin();
        set => _CA = value;
    }
    private static ChronoAssassin _CA;
    private static DeathKnight DK
    {
        get => _DK ??= new DeathKnight();
        set => _DK = value;
    }
    private static DeathKnight _DK;
    private static DoomKnight DoomK
    {
        get => _DoomK ??= new DoomKnight();
        set => _DoomK = value;
    }
    private static DoomKnight _DoomK;
    private static DrakelWarlord DW
    {
        get => _DW ??= new DrakelWarlord();
        set => _DW = value;
    }
    private static DrakelWarlord _DW;
    private static LegionDoomKnight LDK
    {
        get => _LDK ??= new LegionDoomKnight();
        set => _LDK = value;
    }
    private static LegionDoomKnight _LDK;
    private static LegendaryElementalWarrior LEW
    {
        get => _LEW ??= new LegendaryElementalWarrior();
        set => _LEW = value;
    }
    private static LegendaryElementalWarrior _LEW;
    private static Renegade Ren
    {
        get => _Ren ??= new Renegade();
        set => _Ren = value;
    }
    private static Renegade _Ren;
    private static UndeadSlayer US
    {
        get => _US ??= new UndeadSlayer();
        set => _US = value;
    }
    private static UndeadSlayer _US;
    #endregion Member

    #region Seasonal
    private static AlphaPirate APir
    {
        get => _APir ??= new AlphaPirate();
        set => _APir = value;
    }
    private static AlphaPirate _APir;
    private static DarkLord DL
    {
        get => _DL ??= new DarkLord();
        set => _DL = value;
    }
    private static DarkLord _DL;
    private static EvolvedLeprechaun EL
    {
        get => _EL ??= new EvolvedLeprechaun();
        set => _EL = value;
    }
    private static EvolvedLeprechaun _EL;
    private static ExaltedHarbinger EH
    {
        get => _EH ??= new ExaltedHarbinger();
        set => _EH = value;
    }
    private static ExaltedHarbinger _EH;
    private static FrostvalBarbarian FB
    {
        get => _FB ??= new FrostvalBarbarian();
        set => _FB = value;
    }
    private static FrostvalBarbarian _FB;
    private static LegionSwordMasterAssassin LSMA
    {
        get => _LSMA ??= new LegionSwordMasterAssassin();
        set => _LSMA = value;
    }
    private static LegionSwordMasterAssassin _LSMA;
    private static NorthlandsMonk NM
    {
        get => _NM ??= new NorthlandsMonk();
        set => _NM = value;
    }
    private static NorthlandsMonk _NM;
    private static PirateClass Pirate
    {
        get => _Pirate ??= new PirateClass();
        set => _Pirate = value;
    }
    private static PirateClass _Pirate;
    private static ShadowDragonShinobi SDS
    {
        get => _SDS ??= new ShadowDragonShinobi();
        set => _SDS = value;
    }
    private static ShadowDragonShinobi _SDS;
    private static PumpkinLord PL
    {
        get => _PL ??= new PumpkinLord();
        set => _PL = value;
    }
    private static PumpkinLord _PL;
    private static VampireLord VL
    {
        get => _VL ??= new VampireLord();
        set => _VL = value;
    }
    private static VampireLord _VL;
    private static NoHollowbornClass NHBC
    {
        get => _NHBC ??= new NoHollowbornClass();
        set => _NHBC = value;
    }
    private static NoHollowbornClass _NHBC;
    #endregion Seasonal

    #region Various
    private static AbyssalAngelsShadow AAS
    {
        get => _AAS ??= new AbyssalAngelsShadow();
        set => _AAS = value;
    }
    private static AbyssalAngelsShadow _AAS;
    private static ArchFiend AF
    {
        get => _AF ??= new ArchFiend();
        set => _AF = value;
    }
    private static ArchFiend _AF;
    private static BloodSorceress BS
    {
        get => _BS ??= new BloodSorceress();
        set => _BS = value;
    }
    private static BloodSorceress _BS;
    private static DoomMetalNecro DMN
    {
        get => _DMN ??= new DoomMetalNecro();
        set => _DMN = value;
    }
    private static DoomMetalNecro _DMN;
    private static Dragonslayer DS
    {
        get => _DS ??= new Dragonslayer();
        set => _DS = value;
    }
    private static Dragonslayer _DS;
    private static DragonslayerGeneral DSG
    {
        get => _DSG ??= new DragonslayerGeneral();
        set => _DSG = value;
    }
    private static DragonslayerGeneral _DSG;
    private static DragonShinobi DSS
    {
        get => _DSS ??= new DragonShinobi();
        set => _DSS = value;
    }
    private static DragonShinobi _DSS;
    private static Enforcer Enf
    {
        get => _Enf ??= new Enforcer();
        set => _Enf = value;
    }
    private static Enforcer _Enf;
    private static ExaltedSoulCleaver ESC
    {
        get => _ESC ??= new ExaltedSoulCleaver();
        set => _ESC = value;
    }
    private static ExaltedSoulCleaver _ESC;
    private static FrostSpiritReaver FSR
    {
        get => _FSR ??= new FrostSpiritReaver();
        set => _FSR = value;
    }
    private static FrostSpiritReaver _FSR;
    private static GrimNecromancer GN
    {
        get => _GN ??= new GrimNecromancer();
        set => _GN = value;
    }
    private static GrimNecromancer _GN;
    private static HighSeasCommander HSC
    {
        get => _HSC ??= new HighSeasCommander();
        set => _HSC = value;
    }
    private static HighSeasCommander _HSC;
    private static InfiniteLegionDC ILDC
    {
        get => _ILDC ??= new InfiniteLegionDC();
        set => _ILDC = value;
    }
    private static InfiniteLegionDC _ILDC;
    private static LightMage LM
    {
        get => _LM ??= new LightMage();
        set => _LM = value;
    }
    private static LightMage _LM;
    private static MechaJouster MJ
    {
        get => _MJ ??= new MechaJouster();
        set => _MJ = value;
    }
    private static MechaJouster _MJ;
    private static MartialArtist MA
    {
        get => _MA ??= new MartialArtist();
        set => _MA = value;
    }
    private static MartialArtist _MA;
    private static Necromancer Necro
    {
        get => _Necro ??= new Necromancer();
        set => _Necro = value;
    }
    private static Necromancer _Necro;
    private static NeoMetalNecro NMN
    {
        get => _NMN ??= new NeoMetalNecro();
        set => _NMN = value;
    }
    private static NeoMetalNecro _NMN;
    private static ProtoSartorium PS
    {
        get => _PS ??= new ProtoSartorium();
        set => _PS = value;
    }
    private static ProtoSartorium _PS;
    private static Rustbucket RB
    {
        get => _RB ??= new Rustbucket();
        set => _RB = value;
    }
    private static Rustbucket _RB;
    private static ScarletSorceress SS
    {
        get => _SS ??= new ScarletSorceress();
        set => _SS = value;
    }
    private static ScarletSorceress _SS;
    private static SkyChargedGrenadier SCG
    {
        get => _SCG ??= new SkyChargedGrenadier();
        set => _SCG = value;
    }
    private static SkyChargedGrenadier _SCG;
    private static SwordMaster SM
    {
        get => _SM ??= new SwordMaster();
        set => _SM = value;
    }
    private static SwordMaster _SM;
    private static Sentinel Sentinel
    {
        get => _Sentinel ??= new Sentinel();
        set => _Sentinel = value;
    }
    private static Sentinel _Sentinel;
    #endregion Various

    #region End game
    private static ArcanaInvoker AI
    {
        get => _AI ??= new ArcanaInvoker();
        set => _AI = value;
    }
    private static ArcanaInvoker _AI;
    private static CoreArchMage AM
    {
        get => _AM ??= new CoreArchMage();
        set => _AM = value;
    }
    private static CoreArchMage _AM;
    private static ArchPaladin AP
    {
        get => _AP ??= new ArchPaladin();
        set => _AP = value;
    }
    private static ArchPaladin _AP;
    private static ChaosAvengerClass CAV
    {
        get => _CAV ??= new ChaosAvengerClass();
        set => _CAV = value;
    }
    private static ChaosAvengerClass _CAV;
    private static DragonOfTime DOT
    {
        get => _DOT ??= new DragonOfTime();
        set => _DOT = value;
    }
    private static DragonOfTime _DOT;
    private static HBVNonInsig HBV
    {
        get => _HBV ??= new HBVNonInsig();
        set => _HBV = value;
    }
    private static HBVNonInsig _HBV;
    private static KingsEcho KE
    {
        get => _KE ??= new KingsEcho();
        set => _KE = value;
    }
    private static KingsEcho _KE;
    private static Lich lich
    {
        get => _lich ??= new Lich();
        set => _lich = value;
    }
    private static Lich _lich;
    private static LightCaster LC
    {
        get => _LC ??= new LightCaster();
        set => _LC = value;
    }
    private static LightCaster _LC;
    private static CoreLR LR
    {
        get => _LR ??= new CoreLR();
        set => _LR = value;
    }
    private static CoreLR _LR;
    private static SovereignOfStorms SOS
    {
        get => _SOS ??= new SovereignOfStorms();
        set => _SOS = value;
    }
    private static SovereignOfStorms _SOS;
    private static VerusDoomKnightClass VDK
    {
        get => _VDK ??= new VerusDoomKnightClass();
        set => _VDK = value;
    }
    private static VerusDoomKnightClass _VDK;
    private static CoreVHL VHL
    {
        get => _VHL ??= new CoreVHL();
        set => _VHL = value;
    }
    private static CoreVHL _VHL;
    private static CoreYnR YNR
    {
        get => _YNR ??= new CoreYnR();
        set => _YNR = value;
    }
    private static CoreYnR _YNR;
    #endregion End game
    #endregion 




    #region Scion of Flames
    private static ScionofFlames SOF
    {
        get => _SOF ??= new ScionofFlames();
        set => _SOF = value;
    }
    private static ScionofFlames _SOF;
    #endregion


    public string OptionsStorage = "ClassLengkap";
    public bool DontPreconfigure = true;
    public List<IOption> Options = new()
    {
        new Option<ClassFarmMode>(
            "FarmMode",
            "Mode Farming Class",
            "Pilih mode farming class yang ingin dijalankan",
            ClassFarmMode.Semua_Class_Gratis_Otomatis
        ),
        new Option<SpecificClassTarget>(
            "TargetClass",
            "Target Class Spesifik",
            "Pilih class target jika mode yang dipilih adalah 'Pilih_Class_Spesifik'",
            SpecificClassTarget.ArchPaladin
        ),
        new Option<bool>(
            "RankALL",
            "Rank Up ke Rank 10",
            "Otomatis menaikkan rank class ke Rank 10 setelah berhasil didapatkan",
            true
        ),
        new Option<bool>(
            "BankAfterFarm",
            "Simpan ke Bank Selesai Farm",
            "Pindahkan class ke Bank setelah didapatkan agar inventory tas tetap lega",
            false
        ),
        new Option<bool>(
            "IncludeEndgameInAuto",
            "Sertakan Endgame Hardcore di Auto",
            "Ikutkan class Endgame berat (VHL, AM, DoT, VDK, AI) saat mode 'Semua Class Gratis Otomatis' (Default false agar bot cepat)",
            false
        ),
        new Option<bool>(
            "IncludeLegion",
            "Sertakan Legion Classes",
            "Sertakan class Undead Legion (Legion Revenant, SwordMaster, ILDC, dll) jika akun sudah bergabung Legion",
            false
        ),
        new Option<bool>(
            "IncludeMember",
            "Sertakan Member Classes",
            "Sertakan class khusus Member jika akun memiliki membership aktif",
            false
        ),
        CoreBots.Instance.SkipOptions,
    };

    public void ScriptMain(IScriptInterface Bot)
    {
        int GoldBoostID = Bot.Boosts.GetBoostID(BoostType.Gold, true);
        int ClassBoostID = Bot.Boosts.GetBoostID(BoostType.Class, true);
        int ExperienceBoostID = Bot.Boosts.GetBoostID(BoostType.Experience, true);
        int ReputationBoostID = Bot.Boosts.GetBoostID(BoostType.Reputation, true);

        Core.BankingBlackList.AddRange(
            Bot.Inventory.Items.Where(x =>
                    x.ID == GoldBoostID
                    || x.ID == ClassBoostID
                    || x.ID == ExperienceBoostID
                    || x.ID == ReputationBoostID
                )
                .Cast<ItemBase>()
                .Select(item => item.Name)
        );

        // Batasi percobaan quest 2-3x maksimal & timeout cepat
        Core.AcceptandCompleteTries = 3;
        Bot.Options.QuestAcceptAndCompleteTries = 3;
        Bot.Wait.QuestActionTimeout = 4;
        Bot.Wait.OverrideTimeout = true;
        Core.AutoSkipOnQuestFailure = true;

        Core.SetOptions();

        RunClassFarming();

        Core.SetOptions(false);
    }

    public void RunClassFarming()
    {
        ClassFarmMode mode = Bot.Config!.Get<ClassFarmMode>("FarmMode");
        bool rankUp = Bot.Config!.Get<bool>("RankALL");
        bool includeEndgame = Bot.Config!.Get<bool>("IncludeEndgameInAuto");
        bool includeLegion = Bot.Config!.Get<bool>("IncludeLegion");
        bool includeMember = Bot.Config!.Get<bool>("IncludeMember");

        Core.Logger($"=== [ClassLengkap] Memulai Script KannaKiwek ===");
        Core.Logger($"[Mode Terpilih]: {mode}");
        Core.Logger($"[Rank Up ke Rank 10]: {rankUp}");
        Core.Logger($"[Sertakan Endgame di Auto]: {includeEndgame}");
        Core.Logger($"[Sertakan Legion]: {includeLegion}");
        Core.Logger($"[Sertakan Member]: {includeMember}");

        switch (mode)
        {
            case ClassFarmMode.Semua_Class_Gratis_Otomatis:
                StarterClasses();
                StoryAndDropClasses(rankUp);
                ReputationClasses(rankUp);
                DailyClasses(rankUp);
                SeasonalClasses(rankUp);
                if (includeEndgame)
                    EndgameClasses(rankUp);
                if (includeLegion)
                    LegionClasses(rankUp);
                if (includeMember)
                    MemberClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Starter_dan_Gold:
                StarterClasses();
                break;

            case ClassFarmMode.Kategori_Story_Drop_dan_Early:
                StoryAndDropClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Reputation_Classes:
                ReputationClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Daily_Classes:
                DailyClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Seasonal_Free:
                SeasonalClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Endgame_Tier:
                EndgameClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Legion_Classes:
                LegionClasses(rankUp);
                break;

            case ClassFarmMode.Kategori_Member_Classes:
                MemberClasses(rankUp);
                break;

            case ClassFarmMode.Pilih_Class_Spesifik:
                RunSpecificClass(rankUp);
                break;
        }

        Core.Logger($"=== [ClassLengkap] Selesai Semua Tugas! ===");
    }

    #region Starter & Gold Classes
    public void StarterClasses()
    {
        Core.Logger("=== Memeriksa & Membeli Class Starter & Gold ===");
        Adv.GearStore(EnhAfter: true);

        BuyClassIfMissing("Warrior", "trainers", 170);
        BuyClassIfMissing("Mage", "trainers", 174);
        BuyClassIfMissing("Healer", "trainers", 176);
        BuyClassIfMissing("Rogue", "trainers", 172);
        BuyClassIfMissing("Ninja", "classhalla", 178);
        BuyClassIfMissing("Barber", "barber", 299);
        BuyClassIfMissing("Oracle", "classhalla", 299);
        BuyClassIfMissing("Battle Warrior", "classhalla", 222);
        BuyClassIfMissing("Battle Healer", "classhalla", 222);
        BuyClassIfMissing("No Class", "classhalla", 222);

        Adv.GearStore(true, true);
        if (Bot.Config!.Get<bool>("BankAfterFarm"))
        {
            Core.ToBank(new[] { "Warrior", "Mage", "Healer", "Rogue", "Ninja", "Barber", "Oracle", "Battle Warrior", "Battle Healer", "No Class" });
        }
        Core.Logger("=== Class Starter & Gold Selesai! ===");
    }

    private void BuyClassIfMissing(string className, string map, int shopId)
    {
        if (Core.CheckInventory(className, toInv: false))
        {
            Core.Logger($"[Sudah Punya] {className} sudah ada di akun, lewati.");
            return;
        }
        try
        {
            Core.Logger($"[Beli Starter] Membeli class {className} di /{map} shop {shopId}...");
            Core.BuyItem(map, shopId, className);
        }
        catch (Exception ex)
        {
            Core.Logger($"[Gagal Beli] {className}: {ex.Message}");
        }
    }
    #endregion

    #region Story, Drop & Early-Mid Classes
    public void StoryAndDropClasses(bool rankUpClass)
    {
        Core.Logger("=== Menjalankan Class Story, Drop & Early-Mid ===");

        CheckAndExecute("Blood Sorceress", () => BS.GetBSorc(rankUpClass), rankUpClass);
        CheckAndExecute("Scarlet Sorceress", () => SS.GetSSorc(rankUpClass), rankUpClass);
        CheckAndExecute("Dragonslayer", () => DS.GetDragonslayer(rankUpClass), rankUpClass);
        CheckAndExecute("Dragonslayer General", () => DSG.GetDSGeneral(rankUpClass), rankUpClass);
        CheckAndExecute("DragonSoul Shinobi", () => DSS.GetDSS(rankUpClass), rankUpClass);
        CheckAndExecute("Enforcer", () => Enf.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Rustbucket", () => RB.GetRustbucket(rankUpClass), rankUpClass);
        CheckAndExecute("ProtoSartorium", () => PS.GetPS(rankUpClass), rankUpClass);
        CheckAndExecute("Martial Artist", () => MA.GetMartialArtist(rankUpClass), rankUpClass);
        CheckAndExecute("MechaJouster", () => MJ.GetMJ(rankUpClass), rankUpClass);
        CheckAndExecute("Necromancer", () => Necro.GetNecromancer(rankUpClass), rankUpClass);
        CheckAndExecute("Scion of Flames", () => SOF.GetScionofFlames(rankUpClass), rankUpClass);
        CheckAndExecute("HighSeas Commander", () => HSC.GetHSC(rankUpClass), rankUpClass);
        CheckAndExecute("Doom Metal Necro", () => DMN.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Neo Metal Necro", () => NMN.GetClass(rankUpClass), rankUpClass);

        Core.Logger("=== Class Story, Drop & Early-Mid Selesai! ===");
    }
    #endregion

    #region Reputation Classes
    public void ReputationClasses(bool rankUpClass)
    {
        Core.Logger("=== Menjalankan Reputation Classes (F2P Non-Member) ===");

        CheckAndExecute("Shaman", () => Shaman.GetShaman(rankUpClass), rankUpClass);
        CheckAndExecute("Evolved Shaman", () => ES.GetES(rankUpClass), rankUpClass);
        CheckAndExecute("StoneCrusher", () => SC.GetSC(rankUpClass), rankUpClass);
        CheckAndExecute("Master Ranger", () => MR.GetMR(rankUpClass), rankUpClass);
        CheckAndExecute("Eternal Inversionist", () => EI.GetEI(rankUpClass), rankUpClass);
        CheckAndExecute("Arachnomancer", () => Arach.GetArach(rankUpClass), rankUpClass);
        CheckAndExecute("Darkblood StormKing", () => DBSK.GetDSK(rankUpClass), rankUpClass);
        CheckAndExecute("Elemental Dracomancer", () => ED.GetED(rankUpClass), rankUpClass);
        CheckAndExecute("Glacial Berserker", () => GB.GetGB(rankUpClass), rankUpClass);
        CheckAndExecute("Horc Evader", () => HE.GetHE(rankUpClass), rankUpClass);
        CheckAndExecute("Imperial Chunin", () => IC.GetIC(rankUpClass), rankUpClass);
        CheckAndExecute("Lycan", () => Lycan.GetLycan(rankUpClass), rankUpClass);
        CheckAndExecute("Paladin", () => Pal.GetPaladin(rankUpClass), rankUpClass);
        CheckAndExecute("Royal BattleMage", () => RBM.GetRBM(rankUpClass), rankUpClass);
        CheckAndExecute("Thief of Hours", () => TOH.GetToH(rankUpClass), rankUpClass);
        CheckAndExecute("Troll Spellsmith", () => TS.GetTS(rankUpClass), rankUpClass);

        // Chaos Slayer 4 Varian
        CheckAndExecute("Chaos Slayer Mystic", () => CS.GetCS(CSvariant.Mystic, rankUpClass), rankUpClass);
        CheckAndExecute("Chaos Slayer Berserker", () => CS.GetCS(CSvariant.Berserker, rankUpClass), rankUpClass);
        CheckAndExecute("Chaos Slayer Cleric", () => CS.GetCS(CSvariant.Cleric, rankUpClass), rankUpClass);
        CheckAndExecute("Chaos Slayer Thief", () => CS.GetCS(CSvariant.Thief, rankUpClass), rankUpClass);

        Core.Logger("=== Reputation Classes Selesai! ===");
    }
    #endregion

    #region Daily Classes
    public void DailyClasses(bool rankUpClass)
    {
        Core.Logger("=== Menjalankan Daily Classes ===");

        CheckAndExecute("Blaze Binder", () => BB.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("The Collector", Daily.CollectorClass, rankUpClass);
        CheckAndExecute("Cryomancer", () => Cryo.DoCryomancer(rankUpClass), rankUpClass);
        CheckAndExecute("Lord of Order", () => LOO.GetLoO(rankUpClass), rankUpClass);
        CheckAndExecute("ShadowScythe General", Daily.ShadowScytheClass, rankUpClass);

        Core.Logger("=== Daily Classes Selesai! ===");
    }
    #endregion

    #region Seasonal Classes
    public void SeasonalClasses(bool rankUpClass)
    {
        Core.Logger("=== Menjalankan Seasonal Free Classes ===");

        CheckAndExecute("Alpha Pirate", () => APir.GetAlphaPirate(rankUpClass), rankUpClass);
        CheckAndExecute("Pirate", () => Pirate.GetPirate(rankUpClass), rankUpClass);
        CheckAndExecute("Dark Lord", () => DL.GetDL(rankUpClass), rankUpClass);
        CheckAndExecute("Evolved Leprechaun", () => EL.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Frostval Barbarian", () => FB.GetFB(rankUpClass), rankUpClass);
        CheckAndExecute("Northlands Monk", () => NM.GetNlMonk(rankUpClass), rankUpClass);
        CheckAndExecute("Shadow Dragon Shinobi", () => SDS.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Pumpkin Lord", () => PL.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Vampire Lord", () => VL.GetClass(rankUpClass), rankUpClass);

        Core.Logger("=== Seasonal Classes Selesai! ===");
    }
    #endregion

    #region Endgame Tier Classes
    public void EndgameClasses(bool rankUpClass)
    {
        Core.Logger("=== Menjalankan Endgame Tier Classes ===");

        CheckAndExecute("ArchPaladin", () => AP.GetAP(rankUpClass), rankUpClass);
        CheckAndExecute("Dragon of Time", () => DOT.GetDoT(rankUpClass, doExtra: false), rankUpClass);
        CheckAndExecute("Void Highlord", () => VHL.GetVHL(rankUpClass), rankUpClass);
        CheckAndExecute("Yami no Ronin", () => YNR.GetYnR(rankUpClass), rankUpClass);
        CheckAndExecute("ArchMage", () => AM.GetAM(rankUpClass), rankUpClass);
        CheckAndExecute("Verus DoomKnight", () => VDK.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Arcana Invoker", () => AI.GetAI(rankUpClass), rankUpClass);
        CheckAndExecute("King's Echo", () => KE.GetKE(rankUpClass), rankUpClass);
        CheckAndExecute("Sovereign of Storms", () => SOS.GetSOS(rankUpClass), rankUpClass);
        CheckAndExecute("Hollowborn Vindicator", () => HBV.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Chaos Avenger", () => CAV.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Frost SpiritReaver", () => FSR.GetFSR(rankUpClass), rankUpClass);
        CheckAndExecute("Lich", () => lich.LichClass(rankUpClass), rankUpClass);

        Core.Logger("=== Endgame Tier Classes Selesai! ===");
    }
    #endregion

    #region Legion Classes
    public void LegionClasses(bool rankUpClass)
    {
        if (!Core.isCompletedBefore(793))
        {
            Core.Logger("[Legion] Karakter belum bergabung dengan Undead Legion. Melewati Legion Classes.");
            return;
        }

        Core.Logger("=== Menjalankan Legion Classes ===");

        CheckAndExecute("Legion Revenant", () => LR.GetLR(rankUpClass), rankUpClass);
        CheckAndExecute("SwordMaster", () => SM.GetSwordMaster(rankUpClass), rankUpClass);
        CheckAndExecute("Infinite Legion Dark Caster", () => ILDC.GetILDC(rankUpClass), rankUpClass);
        CheckAndExecute("Exalted Harbinger", () => EH.GetEH(rankUpClass), rankUpClass);
        CheckAndExecute("Legion SwordMaster Assassin", () => LSMA.GetClass(rankUpClass), rankUpClass);

        Core.Logger("=== Legion Classes Selesai! ===");
    }
    #endregion

    #region Member Classes
    public void MemberClasses(bool rankUpClass)
    {
        if (!Core.IsMember)
        {
            Core.Logger("[Member] Akun bukan Member/Legend. Melewati Member Classes.");
            return;
        }

        Core.Logger("=== Menjalankan Member-Only Classes ===");

        CheckAndExecute("Alpha Omega", () => AO.GetAlphaOmega(rankUpClass), rankUpClass);
        CheckAndExecute("Acolyte", () => Acolyte.GetAcolyte(rankUpClass), rankUpClass);
        CheckAndExecute("Bard", () => Bard.GetBard(rankUpClass), rankUpClass);
        CheckAndExecute("BeastMaster", () => BM.GetBM(rankUpClass), rankUpClass);
        CheckAndExecute("Blood Ancient", () => BA.GetBAnc(rankUpClass), rankUpClass);
        CheckAndExecute("Blood Titan", () => BT.Getclass(rankUpClass), rankUpClass);
        CheckAndExecute("Chrono Assassin", () => CA.GetChronoAss(rankUpClass), rankUpClass);
        CheckAndExecute("DeathKnight", () => DK.GetDK(rankUpClass), rankUpClass);
        CheckAndExecute("Death KnightLord", () => DKL.DKL(), rankUpClass);
        CheckAndExecute("DoomKnight", () => DoomK.GetDoomKnight(rankUpClass), rankUpClass);
        CheckAndExecute("Drakel Warlord", () => DW.GetClass(rankUpClass), rankUpClass);
        CheckAndExecute("Legion DoomKnight", () => LDK.GetLDK(rankUpClass), rankUpClass);
        CheckAndExecute("Legendary Elemental Warrior", () => LEW.GetLEW(rankUpClass), rankUpClass);
        CheckAndExecute("Renegade", () => Ren.Getclass(rankUpClass), rankUpClass);
        CheckAndExecute("UndeadSlayer", () => US.GetUS(rankUpClass), rankUpClass);

        Core.Logger("=== Member-Only Classes Selesai! ===");
    }
    #endregion

    #region Specific Class Target
    public void RunSpecificClass(bool rankUpClass)
    {
        SpecificClassTarget target = Bot.Config!.Get<SpecificClassTarget>("TargetClass");
        Core.Logger($"=== [Target Spesifik] Menjalankan: {target} ===");

        switch (target)
        {
            case SpecificClassTarget.ArchPaladin:
                CheckAndExecute("ArchPaladin", () => AP.GetAP(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Dragon_of_Time:
                CheckAndExecute("Dragon of Time", () => DOT.GetDoT(rankUpClass, doExtra: false), rankUpClass);
                break;
            case SpecificClassTarget.Void_Highlord:
                CheckAndExecute("Void Highlord", () => VHL.GetVHL(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Yami_no_Ronin:
                CheckAndExecute("Yami no Ronin", () => YNR.GetYnR(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.ArchMage:
                CheckAndExecute("ArchMage", () => AM.GetAM(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Verus_DoomKnight:
                CheckAndExecute("Verus DoomKnight", () => VDK.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Arcana_Invoker:
                CheckAndExecute("Arcana Invoker", () => AI.GetAI(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Chaos_Avenger:
                CheckAndExecute("Chaos Avenger", () => CAV.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.King_Echo:
                CheckAndExecute("King's Echo", () => KE.GetKE(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Sovereign_of_Storms:
                CheckAndExecute("Sovereign of Storms", () => SOS.GetSOS(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Hollowborn_Vindicator:
                CheckAndExecute("Hollowborn Vindicator", () => HBV.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Scion_of_Flames:
                CheckAndExecute("Scion of Flames", () => SOF.GetScionofFlames(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Frost_SpiritReaver:
                CheckAndExecute("Frost SpiritReaver", () => FSR.GetFSR(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Lich:
                CheckAndExecute("Lich", () => lich.LichClass(rankUpClass), rankUpClass);
                break;

            case SpecificClassTarget.Lord_of_Order:
                CheckAndExecute("Lord of Order", () => LOO.GetLoO(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Blaze_Binder:
                CheckAndExecute("Blaze Binder", () => BB.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.The_Collector:
                CheckAndExecute("The Collector", Daily.CollectorClass, rankUpClass);
                break;
            case SpecificClassTarget.Cryomancer:
                CheckAndExecute("Cryomancer", () => Cryo.DoCryomancer(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.ShadowScythe_General:
                CheckAndExecute("ShadowScythe General", Daily.ShadowScytheClass, rankUpClass);
                break;

            case SpecificClassTarget.Vampire_Lord:
                CheckAndExecute("Vampire Lord", () => VL.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Shaman:
                CheckAndExecute("Shaman", () => Shaman.GetShaman(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Evolved_Shaman:
                CheckAndExecute("Evolved Shaman", () => ES.GetES(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.StoneCrusher:
                CheckAndExecute("StoneCrusher", () => SC.GetSC(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Master_Ranger:
                CheckAndExecute("Master Ranger", () => MR.GetMR(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Eternal_Inversionist:
                CheckAndExecute("Eternal Inversionist", () => EI.GetEI(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Arachnomancer:
                CheckAndExecute("Arachnomancer", () => Arach.GetArach(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Darkblood_StormKing:
                CheckAndExecute("Darkblood StormKing", () => DBSK.GetDSK(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Elemental_Dracomancer:
                CheckAndExecute("Elemental Dracomancer", () => ED.GetED(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Glacial_Berserker:
                CheckAndExecute("Glacial Berserker", () => GB.GetGB(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Horc_Evader:
                CheckAndExecute("Horc Evader", () => HE.GetHE(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Imperial_Chunin:
                CheckAndExecute("Imperial Chunin", () => IC.GetIC(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Lycan:
                CheckAndExecute("Lycan", () => Lycan.GetLycan(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Paladin:
                CheckAndExecute("Paladin", () => Pal.GetPaladin(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Royal_BattleMage:
                CheckAndExecute("Royal BattleMage", () => RBM.GetRBM(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Thief_of_Hours:
                CheckAndExecute("Thief of Hours", () => TOH.GetToH(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Troll_Spellsmith:
                CheckAndExecute("Troll Spellsmith", () => TS.GetTS(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Chaos_Slayer_Mystic:
                CheckAndExecute("Chaos Slayer Mystic", () => CS.GetCS(CSvariant.Mystic, rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Chaos_Slayer_Berserker:
                CheckAndExecute("Chaos Slayer Berserker", () => CS.GetCS(CSvariant.Berserker, rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Chaos_Slayer_Cleric:
                CheckAndExecute("Chaos Slayer Cleric", () => CS.GetCS(CSvariant.Cleric, rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Chaos_Slayer_Thief:
                CheckAndExecute("Chaos Slayer Thief", () => CS.GetCS(CSvariant.Thief, rankUpClass), rankUpClass);
                break;

            case SpecificClassTarget.Blood_Sorceress:
                CheckAndExecute("Blood Sorceress", () => BS.GetBSorc(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Scarlet_Sorceress:
                CheckAndExecute("Scarlet Sorceress", () => SS.GetSSorc(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Necromancer:
                CheckAndExecute("Necromancer", () => Necro.GetNecromancer(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Dragonslayer:
                CheckAndExecute("Dragonslayer", () => DS.GetDragonslayer(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Dragonslayer_General:
                CheckAndExecute("Dragonslayer General", () => DSG.GetDSGeneral(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.DragonSoul_Shinobi:
                CheckAndExecute("DragonSoul Shinobi", () => DSS.GetDSS(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Enforcer:
                CheckAndExecute("Enforcer", () => Enf.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Rustbucket:
                CheckAndExecute("Rustbucket", () => RB.GetRustbucket(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.ProtoSartorium:
                CheckAndExecute("ProtoSartorium", () => PS.GetPS(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Martial_Artist:
                CheckAndExecute("Martial Artist", () => MA.GetMartialArtist(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.MechaJouster:
                CheckAndExecute("MechaJouster", () => MJ.GetMJ(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.HighSeas_Commander:
                CheckAndExecute("HighSeas Commander", () => HSC.GetHSC(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Doom_Metal_Necro:
                CheckAndExecute("Doom Metal Necro", () => DMN.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Neo_Metal_Necro:
                CheckAndExecute("Neo Metal Necro", () => NMN.GetClass(rankUpClass), rankUpClass);
                break;

            case SpecificClassTarget.Alpha_Pirate:
                CheckAndExecute("Alpha Pirate", () => APir.GetAlphaPirate(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Pirate:
                CheckAndExecute("Pirate", () => Pirate.GetPirate(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Dark_Lord:
                CheckAndExecute("Dark Lord", () => DL.GetDL(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Evolved_Leprechaun:
                CheckAndExecute("Evolved Leprechaun", () => EL.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Frostval_Barbarian:
                CheckAndExecute("Frostval Barbarian", () => FB.GetFB(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Northlands_Monk:
                CheckAndExecute("Northlands Monk", () => NM.GetNlMonk(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Shadow_Dragon_Shinobi:
                CheckAndExecute("Shadow Dragon Shinobi", () => SDS.GetClass(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Pumpkin_Lord:
                CheckAndExecute("Pumpkin Lord", () => PL.GetClass(rankUpClass), rankUpClass);
                break;

            case SpecificClassTarget.Legion_Revenant:
                CheckAndExecute("Legion Revenant", () => LR.GetLR(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.SwordMaster:
                CheckAndExecute("SwordMaster", () => SM.GetSwordMaster(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Infinite_Legion_Dark_Caster:
                CheckAndExecute("Infinite Legion Dark Caster", () => ILDC.GetILDC(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Exalted_Harbinger:
                CheckAndExecute("Exalted Harbinger", () => EH.GetEH(rankUpClass), rankUpClass);
                break;
            case SpecificClassTarget.Legion_SwordMaster_Assassin:
                CheckAndExecute("Legion SwordMaster Assassin", () => LSMA.GetClass(rankUpClass), rankUpClass);
                break;

            case SpecificClassTarget.Warrior:
                BuyClassIfMissing("Warrior", "trainers", 170);
                break;
            case SpecificClassTarget.Mage:
                BuyClassIfMissing("Mage", "trainers", 174);
                break;
            case SpecificClassTarget.Healer:
                BuyClassIfMissing("Healer", "trainers", 176);
                break;
            case SpecificClassTarget.Rogue:
                BuyClassIfMissing("Rogue", "trainers", 172);
                break;
            case SpecificClassTarget.Ninja:
                BuyClassIfMissing("Ninja", "classhalla", 178);
                break;
            case SpecificClassTarget.Barber:
                BuyClassIfMissing("Barber", "barber", 299);
                break;
            case SpecificClassTarget.Oracle:
                BuyClassIfMissing("Oracle", "classhalla", 299);
                break;
        }
    }
    #endregion

    #region Helper Methods
    private void CheckAndExecute(string className, Action action, bool rankUpClass)
    {
        InventoryItem? classItem = Bot.Inventory.Items
            .Concat(Bot.Bank.Items)
            .FirstOrDefault(x => x.Category == ItemCategory.Class && x.Name.Equals(className, StringComparison.OrdinalIgnoreCase));

        if (classItem != null)
        {
            Core.Logger($"[Sudah Dimiliki] Class '{className}' sudah ada di akun.");
            if (rankUpClass && classItem.Quantity < 302500)
            {
                Core.Logger($"[Rank Up] '{className}' belum Rank 10 (CP: {classItem.Quantity}/302,500). Menaikkan ke Rank 10...");
                try
                {
                    Adv.GearStore(EnhAfter: true);
                    Adv.RankUpClass(className);
                    Adv.GearStore(true, true);
                }
                catch (Exception ex)
                {
                    Core.Logger($"[Rank Up Error] {className}: {ex.Message}");
                }
            }
            if (Bot.Config!.Get<bool>("BankAfterFarm") && Bot.Inventory.Contains(className))
            {
                Core.ToBank(className);
            }
            return;
        }

        Core.Logger($"========================================================");
        Core.Logger($"[FARMING] Memulai proses mendapatkan class: {className}");
        Core.Logger($"========================================================");

        try
        {
            Adv.GearStore(EnhAfter: true);
            action();
            Adv.GearStore(true, true);

            if (Bot.Config!.Get<bool>("BankAfterFarm") && Bot.Inventory.Contains(className))
            {
                Core.ToBank(className);
                Core.Logger($"[Bank] Class '{className}' berhasil disimpan ke Bank.");
            }
        }
        catch (Exception ex)
        {
            Core.Logger($"[LEWATI / ERROR] Terjadi kendala saat farming '{className}': {ex.Message}");
        }
    }
    #endregion
}
