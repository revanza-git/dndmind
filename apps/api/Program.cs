using System.Text.Json;
using System.Text.RegularExpressions;
using System.Text;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Npgsql;
using NpgsqlTypes;

const string DemoClientOwnerId = "dndmind-demo-client";
var demoCampaignId = Guid.Parse("11111111-1111-1111-1111-111111111111");

var builder = WebApplication.CreateBuilder(args);

var connectionString =
    builder.Configuration.GetConnectionString("Postgres")
    ?? builder.Configuration["POSTGRES_CONNECTION_STRING"]
    ?? "Host=localhost;Port=5432;Database=dndmind;Username=dndmind;Password=dndmind";

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentClientService, CurrentClientService>();
builder.Services.AddTransient<CloudRunIdentityTokenHandler>();
builder.Services.AddHttpClient("ai-worker", client =>
{
    var workerUrl = builder.Configuration["AI_WORKER_URL"] ?? "http://localhost:8001";
    client.BaseAddress = new Uri(workerUrl);
}).AddHttpMessageHandler<CloudRunIdentityTokenHandler>();
builder.Services.AddCors(options =>
{
    var allowedOrigins = DeploymentConfig.ReadCsv(builder.Configuration["CORS_ALLOWED_ORIGINS"]);
    options.AddDefaultPolicy(policy =>
    {
        if (allowedOrigins.Length > 0)
        {
            policy.WithOrigins(allowedOrigins).AllowAnyMethod().AllowAnyHeader();
            return;
        }

        if (builder.Environment.IsDevelopment())
        {
            policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader();
            return;
        }

        policy.SetIsOriginAllowed(_ => false).AllowAnyMethod().AllowAnyHeader();
    });
});

var app = builder.Build();
app.UseCors();
await EnsureRagSchema(app.Services.GetRequiredService<NpgsqlDataSource>());
await EnsureDemoSeedData(app.Services.GetRequiredService<NpgsqlDataSource>(), demoCampaignId, DemoClientOwnerId);

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", service = "api" }));

app.MapGet("/api/campaigns", async (NpgsqlDataSource db) =>
{
    const string sql = """
        SELECT id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        FROM campaigns
        WHERE archived_at IS NULL
        ORDER BY created_at DESC
        """;

    var campaigns = new List<CampaignDto>();
    await using var cmd = db.CreateCommand(sql);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        campaigns.Add(ReadCampaign(reader));
    }

    return Results.Ok(campaigns);
});

app.MapGet("/api/campaigns/archived", async (NpgsqlDataSource db) =>
{
    const string sql = """
        SELECT id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        FROM campaigns
        WHERE archived_at IS NOT NULL
        ORDER BY archived_at DESC, created_at DESC
        """;

    var campaigns = new List<CampaignDto>();
    await using var cmd = db.CreateCommand(sql);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        campaigns.Add(ReadCampaign(reader));
    }

    return Results.Ok(campaigns);
});

app.MapPost("/api/campaigns", async (CreateCampaignRequest request, NpgsqlDataSource db) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "Campaign name is required." });
    }

    const string sql = """
        INSERT INTO campaigns (name, description, system_tone)
        VALUES (@name, @description, @systemTone)
        RETURNING id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    cmd.Parameters.AddWithValue("description", (object?)request.Description ?? DBNull.Value);
    cmd.Parameters.AddWithValue("systemTone", string.IsNullOrWhiteSpace(request.SystemTone)
        ? "Helpful, cinematic, rules-aware, and concise."
        : request.SystemTone.Trim());

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return Results.Created($"/api/campaigns/{reader.GetGuid(0)}", ReadCampaign(reader));
});

app.MapGet("/api/campaigns/{campaignId:guid}", async (Guid campaignId, NpgsqlDataSource db) =>
{
    // Detail reads include archived campaigns so bookmarked/restored campaign references can still resolve.
    const string sql = """
        SELECT id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        FROM campaigns
        WHERE id = @id
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("id", campaignId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? Results.Ok(ReadCampaign(reader)) : Results.NotFound();
});

app.MapPut("/api/campaigns/{campaignId:guid}", async (Guid campaignId, UpdateCampaignRequest request, NpgsqlDataSource db) =>
{
    const string sql = """
        UPDATE campaigns
        SET name = COALESCE(NULLIF(@name, ''), name),
            description = @description,
            system_tone = COALESCE(NULLIF(@systemTone, ''), system_tone)
        WHERE id = @id
          AND archived_at IS NULL
        RETURNING id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("id", campaignId);
    cmd.Parameters.AddWithValue("name", request.Name?.Trim() ?? string.Empty);
    cmd.Parameters.AddWithValue("description", (object?)request.Description ?? DBNull.Value);
    cmd.Parameters.AddWithValue("systemTone", request.SystemTone?.Trim() ?? string.Empty);

    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? Results.Ok(ReadCampaign(reader)) : Results.NotFound();
});

app.MapPost("/api/campaigns/{campaignId:guid}/archive", async (Guid campaignId, NpgsqlDataSource db) =>
{
    const string sql = """
        UPDATE campaigns
        SET archived_at = now(),
            updated_at = now()
        WHERE id = @id
          AND archived_at IS NULL
        RETURNING id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("id", campaignId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? Results.Ok(ReadCampaign(reader)) : Results.NotFound(new { error = "Campaign not found." });
});

app.MapPost("/api/campaigns/{campaignId:guid}/restore", async (Guid campaignId, NpgsqlDataSource db) =>
{
    const string sql = """
        UPDATE campaigns
        SET archived_at = NULL,
            updated_at = now()
        WHERE id = @id
          AND archived_at IS NOT NULL
        RETURNING id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("id", campaignId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? Results.Ok(ReadCampaign(reader)) : Results.NotFound(new { error = "Campaign not found." });
});

app.MapGet("/api/campaigns/{campaignId:guid}/party", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    const string sql = """
        SELECT id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
               hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
               passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
               senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
               death_save_failures, notes, metadata, created_at, updated_at
        FROM party_characters
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        ORDER BY created_at ASC
        """;

    var party = new List<PartyCharacterDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        party.Add(ReadPartyCharacter(reader));
    }

    return Results.Ok(party);
});

app.MapPost("/api/campaigns/{campaignId:guid}/party", async (Guid campaignId, CreatePartyCharacterRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "Character name is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    var validationError = ValidatePartyCharacterInput(Math.Max(1, request.Level), request.CurrentHp, request.MaxHp, request.TempHp, request.DeathSaveSuccesses, request.DeathSaveFailures);
    if (validationError is not null)
    {
        return Results.BadRequest(new { error = validationError });
    }

    const string sql = """
        INSERT INTO party_characters
          (campaign_id, client_owner_id, name, player_name, ancestry, class_summary, level, armor_class,
           hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
           passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages, senses,
           speed, spellcasting, limited_resources, conditions, death_save_successes, death_save_failures,
           notes, metadata)
        VALUES
          (@campaignId, @clientOwnerId, @name, @playerName, @ancestry, @classSummary, @level, @armorClass,
           @maxHp, @currentHp, @tempHp, @initiativeModifier, @passivePerception, @passiveInsight,
           @passiveInvestigation, @savingThrowProficiencies, @skillProficiencies, @languages, @senses,
           @speed, @spellcasting, @limitedResources, @conditions, @deathSaveSuccesses, @deathSaveFailures,
           @notes, @metadata)
        RETURNING id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
                  hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
                  passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
                  senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
                  death_save_failures, notes, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    AddPartyCharacterParameters(cmd, request);

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var character = ReadPartyCharacter(reader);
    await reader.DisposeAsync();
    await InsertPartyEvent(db, character.CampaignId, clientOwnerId, character.Id, "created", "Character created", null, null, character, null);
    return Results.Created($"/api/campaigns/{campaignId}/party/{character.Id}", character);
});

app.MapGet("/api/campaigns/{campaignId:guid}/party/{characterId:guid}", async (Guid campaignId, Guid characterId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var character = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    return character is null ? Results.NotFound() : Results.Ok(character);
});

app.MapPut("/api/campaigns/{campaignId:guid}/party/{characterId:guid}", async (Guid campaignId, Guid characterId, UpdatePartyCharacterRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "Character name is required." });
    }

    var before = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (before is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    var validationError = ValidatePartyCharacterInput(request.Level, request.CurrentHp, request.MaxHp, request.TempHp, request.DeathSaveSuccesses, request.DeathSaveFailures);
    if (validationError is not null)
    {
        return Results.BadRequest(new { error = validationError });
    }

    const string sql = """
        UPDATE party_characters
        SET name = @name,
            player_name = @playerName,
            ancestry = @ancestry,
            class_summary = @classSummary,
            level = @level,
            armor_class = @armorClass,
            hp_max = @maxHp,
            hp_current = @currentHp,
            temp_hp = @tempHp,
            initiative_modifier = @initiativeModifier,
            passive_perception = @passivePerception,
            passive_insight = @passiveInsight,
            passive_investigation = @passiveInvestigation,
            saving_throw_proficiencies = @savingThrowProficiencies,
            skill_proficiencies = @skillProficiencies,
            languages = @languages,
            senses = @senses,
            speed = @speed,
            spellcasting = @spellcasting,
            limited_resources = @limitedResources,
            conditions = @conditions,
            death_save_successes = @deathSaveSuccesses,
            death_save_failures = @deathSaveFailures,
            notes = @notes,
            metadata = @metadata,
            updated_at = now()
        WHERE id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        RETURNING id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
                  hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
                  passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
                  senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
                  death_save_failures, notes, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    AddPartyCharacterParameters(cmd, request);

    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    var after = ReadPartyCharacter(reader);
    await reader.DisposeAsync();
    var eventType = before.Level != after.Level ? "level_up" : "updated";
    await InsertPartyEvent(db, after.CampaignId, clientOwnerId, after.Id, eventType, BuildPartyUpdateTitle(before, after), request.Notes, before, after, null);
    return Results.Ok(after);
});

app.MapDelete("/api/campaigns/{campaignId:guid}/party/{characterId:guid}", async (Guid campaignId, Guid characterId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var before = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (before is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    const string sql = """
        UPDATE party_characters
        SET archived_at = now(), updated_at = now()
        WHERE id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var updated = await cmd.ExecuteNonQueryAsync();
    if (updated == 0)
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    await InsertPartyEvent(db, before.CampaignId, clientOwnerId, before.Id, "deleted", "Character archived", null, before, null, null);
    return Results.NoContent();
});

app.MapPatch("/api/campaigns/{campaignId:guid}/party/{characterId:guid}/hp", async (Guid campaignId, Guid characterId, UpdatePartyHpRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var before = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (before is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    var hpMax = before.MaxHp;
    var validationError = ValidatePartyCharacterInput(before.Level, request.CurrentHp, hpMax, request.TempHp, before.DeathSaveSuccesses, before.DeathSaveFailures);
    if (validationError is not null)
    {
        return Results.BadRequest(new { error = validationError });
    }

    const string sql = """
        UPDATE party_characters
        SET hp_current = @currentHp,
            temp_hp = @tempHp,
            conditions = @conditions,
            updated_at = now()
        WHERE id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        RETURNING id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
                  hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
                  passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
                  senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
                  death_save_failures, notes, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("currentHp", (object?)request.CurrentHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("tempHp", (object?)request.TempHp ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("conditions", NpgsqlDbType.Array | NpgsqlDbType.Text)
    {
        Value = NormalizeStringArray(request.Conditions ?? before.Conditions)
    });
    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var after = ReadPartyCharacter(reader);
    await reader.DisposeAsync();
    await InsertPartyEvent(db, after.CampaignId, clientOwnerId, after.Id, "hp_changed", "HP updated", request.Note, before, after, null);
    return Results.Ok(after);
});

app.MapPatch("/api/campaigns/{campaignId:guid}/party/{characterId:guid}/level", async (Guid campaignId, Guid characterId, UpdatePartyLevelRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var before = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (before is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }
    if (request.Level < 1)
    {
        return Results.BadRequest(new { error = "Level must be at least 1." });
    }

    const string sql = """
        UPDATE party_characters
        SET level = @level,
            updated_at = now()
        WHERE id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        RETURNING id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
                  hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
                  passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
                  senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
                  death_save_failures, notes, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("level", request.Level);
    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var after = ReadPartyCharacter(reader);
    await reader.DisposeAsync();
    await InsertPartyEvent(db, after.CampaignId, clientOwnerId, after.Id, "level_up", $"Level changed to {after.Level}", request.Note, before, after, null);
    return Results.Ok(after);
});

app.MapPost("/api/campaigns/{campaignId:guid}/party/{characterId:guid}/events", async (Guid campaignId, Guid characterId, CreatePartyEventRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var character = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (character is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }
    if (string.IsNullOrWhiteSpace(request.EventType))
    {
        return Results.BadRequest(new { error = "eventType is required." });
    }
    if (request.SessionId is Guid sessionId && !await SessionBelongsToCampaignClient(sessionId, campaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
    }

    var partyEvent = await InsertPartyEvent(
        db,
        character.CampaignId,
        clientOwnerId,
        character.Id,
        request.EventType.Trim(),
        request.Title?.Trim(),
        request.Description?.Trim(),
        null,
        character,
        request.SessionId);
    return Results.Created($"/api/campaigns/{campaignId}/party/{characterId}/events/{partyEvent.Id}", partyEvent);
});

app.MapGet("/api/campaigns/{campaignId:guid}/party/{characterId:guid}/events", async (Guid campaignId, Guid characterId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    var character = await LoadPartyCharacter(characterId, campaignId, clientOwnerId, db);
    if (character is null)
    {
        return Results.NotFound(new { error = "Character not found." });
    }

    var events = await LoadPartyEvents("""
        SELECT id, campaign_id, character_id, event_type, title, description, before_state, after_state, session_id, created_at
        FROM party_character_events
        WHERE character_id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        ORDER BY created_at DESC
        LIMIT 50
        """, db, command =>
        {
            command.Parameters.AddWithValue("characterId", characterId);
            command.Parameters.AddWithValue("campaignId", campaignId);
            command.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        });
    return Results.Ok(events);
});

app.MapGet("/api/campaigns/{campaignId:guid}/party/events", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var events = await LoadPartyEvents("""
        SELECT id, campaign_id, character_id, event_type, title, description, before_state, after_state, session_id, created_at
        FROM party_character_events
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        ORDER BY created_at DESC
        LIMIT 50
        """, db, command =>
        {
            command.Parameters.AddWithValue("campaignId", campaignId);
            command.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        });
    return Results.Ok(events);
});

app.MapGet("/api/campaigns/{campaignId:guid}/sessions", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    const string sql = """
        SELECT id, campaign_id, session_number, title, raw_notes, summary, status, created_at, updated_at
        FROM sessions
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        ORDER BY session_number DESC, created_at DESC
        """;

    var sessions = new List<SessionDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        sessions.Add(ReadSession(reader));
    }

    return Results.Ok(sessions);
});

app.MapPost("/api/campaigns/{campaignId:guid}/sessions", async (Guid campaignId, UpsertSessionRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var campaign = await LoadCampaign(campaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string nextSessionSql = """
        SELECT COALESCE(MAX(session_number), 0) + 1
        FROM sessions
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;
    await using var nextCmd = db.CreateCommand(nextSessionSql);
    nextCmd.Parameters.AddWithValue("campaignId", campaignId);
    nextCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var nextSessionNumber = (int)(await nextCmd.ExecuteScalarAsync() ?? 1);

    const string sql = """
        INSERT INTO sessions (campaign_id, client_owner_id, visibility, session_number, title, raw_notes, summary, status)
        VALUES (@campaignId, @clientOwnerId, 'private', @sessionNumber, @title, @rawNotes, @summary, @status)
        RETURNING id, campaign_id, session_number, title, raw_notes, summary, status, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionNumber", request.SessionNumber > 0 ? request.SessionNumber : nextSessionNumber);
    cmd.Parameters.AddWithValue("title", string.IsNullOrWhiteSpace(request.Title) ? $"Session {nextSessionNumber}" : request.Title.Trim());
    cmd.Parameters.AddWithValue("rawNotes", (object?)request.RawNotes ?? DBNull.Value);
    cmd.Parameters.AddWithValue("summary", (object?)request.Summary ?? DBNull.Value);
    cmd.Parameters.AddWithValue("status", string.IsNullOrWhiteSpace(request.Status) ? "active" : request.Status.Trim());

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return Results.Created($"/api/sessions/{reader.GetGuid(0)}", ReadSession(reader));
});

app.MapGet("/api/sessions/{sessionId:guid}", async (Guid sessionId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var session = await LoadSession(sessionId, clientOwnerId, db);
    return session is null ? Results.NotFound() : Results.Ok(session);
});

app.MapPut("/api/sessions/{sessionId:guid}", async (Guid sessionId, UpsertSessionRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    const string sql = """
        UPDATE sessions
        SET session_number = CASE WHEN @sessionNumber > 0 THEN @sessionNumber ELSE session_number END,
            title = COALESCE(NULLIF(@title, ''), title),
            raw_notes = @rawNotes,
            summary = @summary,
            status = COALESCE(NULLIF(@status, ''), status),
            updated_at = now()
        WHERE id = @sessionId
          AND client_owner_id = @clientOwnerId
          AND EXISTS (
            SELECT 1 FROM campaigns c
            WHERE c.id = sessions.campaign_id
              AND c.archived_at IS NULL
          )
        RETURNING id, campaign_id, session_number, title, raw_notes, summary, status, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("sessionId", sessionId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionNumber", request.SessionNumber);
    cmd.Parameters.AddWithValue("title", request.Title?.Trim() ?? string.Empty);
    cmd.Parameters.AddWithValue("rawNotes", (object?)request.RawNotes ?? DBNull.Value);
    cmd.Parameters.AddWithValue("summary", (object?)request.Summary ?? DBNull.Value);
    cmd.Parameters.AddWithValue("status", request.Status?.Trim() ?? string.Empty);

    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? Results.Ok(ReadSession(reader)) : Results.NotFound();
});

app.MapDelete("/api/sessions/{sessionId:guid}", async (Guid sessionId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var session = await LoadSession(sessionId, clientOwnerId, db);
    if (session is null)
    {
        return Results.NotFound(new { error = "Session not found." });
    }
    if (await LoadCampaign(session.CampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await ClearSessionMemory(session, clientOwnerId, db);

    const string sql = """
        DELETE FROM sessions
        WHERE id = @sessionId
          AND client_owner_id = @clientOwnerId
          AND EXISTS (
            SELECT 1 FROM campaigns c
            WHERE c.id = sessions.campaign_id
              AND c.archived_at IS NULL
          )
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("sessionId", sessionId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound();
});

app.MapPost("/api/sessions/{sessionId:guid}/summarize", async (Guid sessionId, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var session = await LoadSession(sessionId, clientOwnerId, db);
    if (session is null)
    {
        return Results.NotFound(new { error = "Session not found." });
    }
    if (await LoadCampaign(session.CampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (string.IsNullOrWhiteSpace(session.RawNotes))
    {
        return Results.BadRequest(new { error = "Session raw notes are required before summarizing." });
    }

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/ai/summarize-session", new AiWorkerSummarizeSessionRequest(
        session.CampaignId,
        session.Id,
        session.SessionNumber,
        session.Title,
        session.RawNotes ?? string.Empty));

    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI session summary failed", error), statusCode: 502);
    }

    var summary = await workerResponse.Content.ReadFromJsonAsync<SessionSummaryResponse>();
    if (summary is null)
    {
        return Results.Problem("DNDMind could not create a session summary just now. Please try again in a moment.", statusCode: 502);
    }

    await SaveSessionMemory(session, summary, clientOwnerId, db);
    var document = await CreateMemoryDocument(session, summary, clientOwnerId, db);
    var ingestResponse = await client.PostAsJsonAsync("/ai/ingest-document", new AiWorkerIngestDocumentRequest(
        document.Id,
        document.CampaignId,
        document.SourceType,
        document.Title,
        document.Content ?? string.Empty,
        document.Metadata,
        clientOwnerId));

    if (!ingestResponse.IsSuccessStatusCode)
    {
        var error = await ingestResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI memory ingestion failed", error), statusCode: 502);
    }

    var refreshedSession = await LoadSession(sessionId, clientOwnerId, db);
    return Results.Ok(new
    {
        session = refreshedSession,
        summary,
        memoryDocumentId = document.Id
    });
});

app.MapPost("/api/sessions/{sessionId:guid}/clear-memory", async (Guid sessionId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var session = await LoadSession(sessionId, clientOwnerId, db);
    if (session is null)
    {
        return Results.NotFound(new { error = "Session not found." });
    }
    if (await LoadCampaign(session.CampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var result = await ClearSessionMemory(session, clientOwnerId, db);
    var refreshedSession = await LoadSession(sessionId, clientOwnerId, db);
    return Results.Ok(new
    {
        session = refreshedSession,
        deletedMemoryEvents = result.DeletedMemoryEvents,
        deletedHooks = result.DeletedHooks,
        deletedNpcs = result.DeletedNpcs,
        deletedQuests = result.DeletedQuests,
        deletedLocations = result.DeletedLocations,
        deletedEncounters = result.DeletedEncounters,
        deletedMemoryDocuments = result.DeletedMemoryDocuments
    });
});

app.MapGet("/api/campaigns/{campaignId:guid}/memory", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    var npcs = await LoadMemoryRows<NpcDto>(db, """
        SELECT id, campaign_id, name, role, description, disposition, last_seen_session_id, metadata, created_at, updated_at
        FROM npcs WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, name
        """, campaignId, clientOwnerId, ReadNpc);
    var quests = await LoadMemoryRows<QuestDto>(db, """
        SELECT id, campaign_id, title, status, description, last_seen_session_id, metadata, created_at, updated_at
        FROM quests WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, title
        """, campaignId, clientOwnerId, ReadQuest);
    var locations = await LoadMemoryRows<LocationDto>(db, """
        SELECT id, campaign_id, name, description, location_type, last_seen_session_id, metadata, created_at, updated_at
        FROM locations WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, name
        """, campaignId, clientOwnerId, ReadLocation);
    var encounters = await LoadMemoryRows<EncounterDto>(db, """
        SELECT id, campaign_id, session_id, title, summary, outcome, metadata, created_at
        FROM encounters WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId AND archived_at IS NULL ORDER BY created_at DESC, title
        """, campaignId, clientOwnerId, ReadEncounter);
    var events = await LoadMemoryRows<MemoryEventDto>(db, """
        SELECT id, campaign_id, session_id, event_type, title, description, metadata, created_at
        FROM memory_events WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY created_at DESC LIMIT 50
        """, campaignId, clientOwnerId, ReadMemoryEvent);
    var hooks = await LoadMemoryRows<HookDto>(db, """
        SELECT id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        FROM hooks WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, created_at DESC, title
        """, campaignId, clientOwnerId, ReadHook);

    return Results.Ok(new CampaignMemoryDto(npcs, quests, locations, encounters, events, hooks));
});

app.MapGet("/api/campaigns/{campaignId:guid}/continuity", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);
    var records = await LoadContinuityRecords(campaignId, clientOwnerId, db, includeArchived: false);
    return Results.Ok(records);
});

app.MapPost("/api/campaigns/{campaignId:guid}/continuity", async (Guid campaignId, SaveContinuityRecordRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var validation = await ValidateContinuityWrite(campaignId, clientOwnerId, request, db);
    if (validation.Error is not null)
    {
        return Results.BadRequest(new { error = validation.Error });
    }

    var status = "proposed";
    var sourceType = NormalizeContinuitySourceType(request.SourceType) ?? "manual";
    var metadata = MergeContinuityMetadata(request.Metadata, clientOwnerId);
    const string sql = """
        INSERT INTO continuity_records (
          campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
          related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata)
        VALUES (
          @campaignId, @clientOwnerId, @type, @title, @body, @status, @occurredAtText, @sessionId,
          @relatedEntityType, @relatedEntityId, @sourceType, @sourceRef, @confidence, @tags, @metadata)
        RETURNING id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
                  related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
                  created_at, updated_at, archived_at
        """;

    await using var cmd = db.CreateCommand(sql);
    AddContinuityWriteParameters(cmd, campaignId, clientOwnerId, request, validation.Type!, status, sourceType, metadata);
    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var record = ReadContinuityRecord(reader);
    return Results.Created($"/api/campaigns/{campaignId}/continuity/{record.Id}", new { id = record.Id, record });
});

app.MapPut("/api/campaigns/{campaignId:guid}/continuity/{recordId:guid}", async (Guid campaignId, Guid recordId, SaveContinuityRecordRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadContinuityRecord(recordId, campaignId, clientOwnerId, db) is null)
    {
        return Results.NotFound(new { error = "Continuity record not found." });
    }

    var validation = await ValidateContinuityWrite(campaignId, clientOwnerId, request, db);
    if (validation.Error is not null)
    {
        return Results.BadRequest(new { error = validation.Error });
    }

    var status = NormalizeContinuityStatus(request.Status) ?? "proposed";
    var sourceType = NormalizeContinuitySourceType(request.SourceType) ?? "manual";
    var metadata = MergeContinuityMetadata(request.Metadata, clientOwnerId);
    const string sql = """
        UPDATE continuity_records
        SET type = @type,
            title = @title,
            body = @body,
            status = @status,
            occurred_at_text = @occurredAtText,
            session_id = @sessionId,
            related_entity_type = @relatedEntityType,
            related_entity_id = @relatedEntityId,
            source_type = @sourceType,
            source_ref = @sourceRef,
            confidence = @confidence,
            tags = @tags,
            metadata = @metadata,
            archived_at = CASE WHEN @status = 'archived' THEN COALESCE(archived_at, now()) ELSE archived_at END
        WHERE id = @recordId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        RETURNING id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
                  related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
                  created_at, updated_at, archived_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("recordId", recordId);
    AddContinuityWriteParameters(cmd, campaignId, clientOwnerId, request, validation.Type!, status, sourceType, metadata);
    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var record = ReadContinuityRecord(reader);
    return Results.Ok(new { id = record.Id, record });
});

app.MapPost("/api/campaigns/{campaignId:guid}/continuity/{recordId:guid}/canonize", async (Guid campaignId, Guid recordId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    return await UpdateContinuityStatus(campaignId, recordId, "canon", null, db, currentClient);
});

app.MapPost("/api/campaigns/{campaignId:guid}/continuity/{recordId:guid}/resolve", async (Guid campaignId, Guid recordId, ResolveContinuityRecordRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    return await UpdateContinuityStatus(campaignId, recordId, "resolved", request.Note, db, currentClient);
});

app.MapPost("/api/campaigns/{campaignId:guid}/continuity/{recordId:guid}/archive", async (Guid campaignId, Guid recordId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    return await UpdateContinuityStatus(campaignId, recordId, "archived", null, db, currentClient);
});

app.MapPost("/api/campaigns/{campaignId:guid}/continuity/check", async (Guid campaignId, ContinuityCheckRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);
    var records = await LoadContinuityRecords(campaignId, clientOwnerId, db, includeArchived: false);
    var selected = (request.RecordIds ?? [])
        .Select(id => records.FirstOrDefault(record => record.Id == id))
        .Where(record => record is not null)
        .Select(record => record!)
        .ToList();
    var textToCheck = string.Join("\n\n", new[] { request.Text }.Where(value => !string.IsNullOrWhiteSpace(value))
        .Concat(selected.Select(record => $"{record.Title}\n{record.Body}"))).Trim();
    if (string.IsNullOrWhiteSpace(textToCheck))
    {
        return Results.BadRequest(new { error = "text or recordIds are required." });
    }

    var warnings = CheckContinuity(textToCheck, records);
    return Results.Ok(new ContinuityCheckResponse(textToCheck, warnings));
});

app.MapPost("/api/campaigns/{campaignId:guid}/npcs", async (Guid campaignId, SaveNpcRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "NPC name is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        INSERT INTO npcs (campaign_id, client_owner_id, name, role, description, disposition, metadata)
        VALUES (@campaignId, @clientOwnerId, @name, @role, @description, @disposition, @metadata)
        ON CONFLICT (campaign_id, client_owner_id, name) DO UPDATE
        SET role = COALESCE(EXCLUDED.role, npcs.role),
            description = COALESCE(EXCLUDED.description, npcs.description),
            disposition = COALESCE(EXCLUDED.disposition, npcs.disposition),
            metadata = npcs.metadata || EXCLUDED.metadata
        RETURNING id, campaign_id, name, role, description, disposition, last_seen_session_id, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    cmd.Parameters.AddWithValue("role", (object?)request.Role?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("disposition", (object?)request.RelationshipToParty?.Trim() ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(BuildStructuredMetadata(
            clientOwnerId,
            new Dictionary<string, object?>
            {
                ["RaceOrSpecies"] = request.RaceOrSpecies,
                ["Personality"] = request.Personality,
                ["Motivation"] = request.Motivation,
                ["Secret"] = request.Secret,
                ["QuestHook"] = request.QuestHook
            },
            request.Image,
            "npc"))
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var npc = ReadNpc(reader);
    return Results.Ok(new { id = npc.Id, npc });
});

app.MapPost("/api/campaigns/{campaignId:guid}/quests", async (Guid campaignId, SaveQuestRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.Title))
    {
        return Results.BadRequest(new { error = "Quest title is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        INSERT INTO quests (campaign_id, client_owner_id, title, status, description, metadata)
        VALUES (@campaignId, @clientOwnerId, @title, @status, @description, @metadata)
        ON CONFLICT (campaign_id, client_owner_id, title) DO UPDATE
        SET status = EXCLUDED.status,
            description = COALESCE(EXCLUDED.description, quests.description),
            metadata = quests.metadata || EXCLUDED.metadata
        RETURNING id, campaign_id, title, status, description, last_seen_session_id, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("title", request.Title.Trim());
    cmd.Parameters.AddWithValue("status", string.IsNullOrWhiteSpace(request.Status) ? "open" : request.Status.Trim());
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            source = "structured_output",
            clientOwnerId,
            request.RelatedNpcs,
            request.Objectives,
            request.Reward,
            request.UnresolvedHooks
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var quest = ReadQuest(reader);
    return Results.Ok(new { id = quest.Id, quest });
});

app.MapPost("/api/campaigns/{campaignId:guid}/locations", async (Guid campaignId, SaveLocationRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "Location name is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        INSERT INTO locations (campaign_id, client_owner_id, name, description, location_type, metadata)
        VALUES (@campaignId, @clientOwnerId, @name, @description, @locationType, @metadata)
        ON CONFLICT (campaign_id, client_owner_id, name) DO UPDATE
        SET description = COALESCE(EXCLUDED.description, locations.description),
            location_type = COALESCE(EXCLUDED.location_type, locations.location_type),
            metadata = locations.metadata || EXCLUDED.metadata
        RETURNING id, campaign_id, name, description, location_type, last_seen_session_id, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("locationType", (object?)request.Type?.Trim() ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            source = "structured_output",
            clientOwnerId,
            request.DangerLevel,
            request.Secrets,
            request.NotableNpcs,
            request.QuestHooks
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var location = ReadLocation(reader);
    return Results.Ok(new { id = location.Id, location });
});

app.MapPost("/api/campaigns/{campaignId:guid}/memory-events", async (Guid campaignId, SaveMemoryEventRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.Title))
    {
        return Results.BadRequest(new { error = "Memory event title is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (request.SessionId is Guid sessionId)
    {
        await using var sessionCmd = db.CreateCommand("""
            SELECT EXISTS (
                SELECT 1 FROM sessions
                WHERE id = @sessionId
                  AND campaign_id = @campaignId
                  AND client_owner_id = @clientOwnerId
            )
            """);
        sessionCmd.Parameters.AddWithValue("sessionId", sessionId);
        sessionCmd.Parameters.AddWithValue("campaignId", campaignId);
        sessionCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        var sessionExists = (bool)(await sessionCmd.ExecuteScalarAsync() ?? false);
        if (!sessionExists)
        {
            return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
        }
    }

    var eventType = string.IsNullOrWhiteSpace(request.EventType) ? "unresolved_hook" : request.EventType.Trim();
    if (eventType is not "unresolved_hook" and not "important_event")
    {
        return Results.BadRequest(new { error = "eventType must be unresolved_hook or important_event." });
    }

    const string sql = """
        INSERT INTO memory_events (campaign_id, client_owner_id, session_id, event_type, title, description, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @eventType, @title, @description, @metadata)
        RETURNING id, campaign_id, session_id, event_type, title, description, metadata, created_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.Add(new NpgsqlParameter("sessionId", NpgsqlDbType.Uuid) { Value = (object?)request.SessionId ?? DBNull.Value });
    cmd.Parameters.AddWithValue("eventType", eventType);
    cmd.Parameters.AddWithValue("title", request.Title.Trim());
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            source = "structured_output",
            clientOwnerId,
            request.RelatedEntityType,
            request.RelatedEntityName
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var memoryEvent = ReadMemoryEvent(reader);
    return Results.Ok(new { id = memoryEvent.Id, memoryEvent });
});

app.MapGet("/api/campaigns/{campaignId:guid}/hooks", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var hooks = await LoadMemoryRows<HookDto>(db, """
        SELECT id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        FROM hooks WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, created_at DESC, title
        """, campaignId, clientOwnerId, ReadHook);
    return Results.Ok(hooks);
});

app.MapPost("/api/campaigns/{campaignId:guid}/hooks", async (Guid campaignId, SaveHookRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.Title))
    {
        return Results.BadRequest(new { error = "Hook title is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (request.SessionId is Guid sessionId && !await SessionBelongsToCampaignClient(sessionId, campaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
    }

    var status = NormalizeHookStatus(request.Status);
    if (status is null)
    {
        return Results.BadRequest(new { error = HookStatusError() });
    }

    const string sql = """
        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @title, @description, @status, @resolution, @relatedEntityType, @relatedEntityName, @metadata)
        RETURNING id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.Add(new NpgsqlParameter("sessionId", NpgsqlDbType.Uuid) { Value = (object?)request.SessionId ?? DBNull.Value });
    cmd.Parameters.AddWithValue("title", request.Title.Trim());
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("status", status);
    cmd.Parameters.AddWithValue("resolution", (object?)request.Resolution?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityType", (object?)request.RelatedEntityType?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityName", (object?)request.RelatedEntityName?.Trim() ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            source = "structured_output",
            clientOwnerId
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    var hook = ReadHook(reader);
    return Results.Ok(new { id = hook.Id, hook });
});

app.MapPatch("/api/campaigns/{campaignId:guid}/hooks/{hookId:guid}", async (Guid campaignId, Guid hookId, UpdateHookRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (request.SessionId is Guid sessionId && !await SessionBelongsToCampaignClient(sessionId, campaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
    }

    var status = request.Status is null ? null : NormalizeHookStatus(request.Status);
    if (request.Status is not null && status is null)
    {
        return Results.BadRequest(new { error = HookStatusError() });
    }

    const string sql = """
        UPDATE hooks
        SET title = COALESCE(NULLIF(@title, ''), title),
            description = COALESCE(@description, description),
            status = COALESCE(@status, status),
            resolution = COALESCE(@resolution, resolution),
            session_id = COALESCE(@sessionId, session_id),
            related_entity_type = COALESCE(@relatedEntityType, related_entity_type),
            related_entity_name = COALESCE(@relatedEntityName, related_entity_name)
        WHERE id = @hookId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        RETURNING id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("hookId", hookId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("title", (object?)request.Title?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("description", (object?)request.Description?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("status", (object?)status ?? DBNull.Value);
    cmd.Parameters.AddWithValue("resolution", (object?)request.Resolution?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("sessionId", (object?)request.SessionId ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityType", (object?)request.RelatedEntityType?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityName", (object?)request.RelatedEntityName?.Trim() ?? DBNull.Value);

    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
    {
        return Results.NotFound(new { error = "Hook not found." });
    }

    var hook = ReadHook(reader);
    return Results.Ok(new { id = hook.Id, hook });
});

app.MapPost("/api/campaigns/{campaignId:guid}/hooks/{hookId:guid}/resolve", async (Guid campaignId, Guid hookId, ResolveHookRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        UPDATE hooks
        SET status = 'resolved',
            resolution = COALESCE(NULLIF(@resolution, ''), resolution)
        WHERE id = @hookId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        RETURNING id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("hookId", hookId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("resolution", (object?)request.Resolution?.Trim() ?? DBNull.Value);
    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
    {
        return Results.NotFound(new { error = "Hook not found." });
    }
    var hook = ReadHook(reader);
    return Results.Ok(new { id = hook.Id, hook });
});

app.MapPost("/api/campaigns/{campaignId:guid}/hooks/{hookId:guid}/drop", async (Guid campaignId, Guid hookId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        UPDATE hooks
        SET status = 'dropped'
        WHERE id = @hookId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        RETURNING id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("hookId", hookId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
    {
        return Results.NotFound(new { error = "Hook not found." });
    }
    var hook = ReadHook(reader);
    return Results.Ok(new { id = hook.Id, hook });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/npcs/{npcId:guid}", async (Guid campaignId, Guid npcId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        DELETE FROM npcs
        WHERE id = @npcId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("npcId", npcId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "NPC not found." });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/quests/{questId:guid}", async (Guid campaignId, Guid questId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        DELETE FROM quests
        WHERE id = @questId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("questId", questId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "Quest not found." });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/locations/{locationId:guid}", async (Guid campaignId, Guid locationId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        DELETE FROM locations
        WHERE id = @locationId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("locationId", locationId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "Location not found." });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/memory-events/{eventId:guid}", async (Guid campaignId, Guid eventId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        DELETE FROM memory_events
        WHERE id = @eventId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("eventId", eventId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "Memory event not found." });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/hooks/{hookId:guid}", async (Guid campaignId, Guid hookId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        DELETE FROM hooks
        WHERE id = @hookId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("hookId", hookId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "Hook not found." });
});

app.MapGet("/api/campaigns/{campaignId:guid}/encounters", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    return Results.Ok(await LoadEncounterPlans(campaignId, clientOwnerId, db));
});

app.MapGet("/api/campaigns/{campaignId:guid}/encounters/{encounterId:guid}", async (Guid campaignId, Guid encounterId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var encounter = await LoadEncounterPlan(encounterId, campaignId, clientOwnerId, db);
    return encounter is null ? Results.NotFound(new { error = "Encounter not found." }) : Results.Ok(encounter);
});

app.MapPost("/api/campaigns/{campaignId:guid}/encounters", async (Guid campaignId, SaveEncounterRequest request, NpgsqlDataSource db, ICurrentClientService currentClient, IHttpClientFactory httpClientFactory) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var title = EncounterTitle(request);
    if (string.IsNullOrWhiteSpace(title))
    {
        return Results.BadRequest(new { error = "Encounter name is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (request.SessionId is not null)
    {
        var session = await LoadSession(request.SessionId.Value, clientOwnerId, db);
        if (session is null || session.CampaignId != campaignId)
        {
            return Results.BadRequest(new { error = "Session must belong to this campaign and browser profile." });
        }
    }

    var status = NormalizeEncounterStatus(request.Status) ?? "planned";
    var monstersJson = EncounterMonsterJson(request);
    var hazardsJson = JsonArrayFromElements(request.Hazards);
    var hooksJson = EncounterHooksJson(request);
    var party = await LoadParty(campaignId, clientOwnerId, db);
    var difficultyEstimate = BuildEncounterDifficultyEstimate(party, request.Monsters);
    var metadata = BuildEncounterMetadata(clientOwnerId, request, difficultyEstimate);

    const string sql = """
        INSERT INTO encounters
          (campaign_id, client_owner_id, session_id, title, description, environment, objective, difficulty_target,
           status, summary, outcome, notes, monsters, hazards, treasure_notes, tactics, hooks, difficulty_estimate, metadata)
        VALUES
          (@campaignId, @clientOwnerId, @sessionId, @title, @description, @environment, @objective, @difficultyTarget,
           @status, @summary, NULL, @notes, @monsters, @hazards, @treasureNotes, @tactics, @hooks, @difficultyEstimate, @metadata)
        ON CONFLICT (campaign_id, client_owner_id, title) DO UPDATE
        SET session_id = EXCLUDED.session_id,
            description = COALESCE(EXCLUDED.description, encounters.description),
            environment = COALESCE(EXCLUDED.environment, encounters.environment),
            objective = COALESCE(EXCLUDED.objective, encounters.objective),
            difficulty_target = COALESCE(EXCLUDED.difficulty_target, encounters.difficulty_target),
            status = EXCLUDED.status,
            summary = COALESCE(EXCLUDED.summary, encounters.summary),
            notes = COALESCE(EXCLUDED.notes, encounters.notes),
            monsters = EXCLUDED.monsters,
            hazards = EXCLUDED.hazards,
            treasure_notes = COALESCE(EXCLUDED.treasure_notes, encounters.treasure_notes),
            tactics = COALESCE(EXCLUDED.tactics, encounters.tactics),
            hooks = EXCLUDED.hooks,
            difficulty_estimate = EXCLUDED.difficulty_estimate,
            archived_at = NULL,
            metadata = encounters.metadata || EXCLUDED.metadata,
            updated_at = now()
        RETURNING id, campaign_id, session_id, title, description, environment, objective, difficulty_target, status,
                  summary, outcome, notes, monsters, hazards, treasure_notes, tactics, hooks, difficulty_estimate,
                  active_combat_id, metadata, created_at, updated_at, archived_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionId", (object?)request.SessionId ?? DBNull.Value);
    cmd.Parameters.AddWithValue("title", title);
    AddEncounterPlanParameters(cmd, request, status, monstersJson, hazardsJson, hooksJson, difficultyEstimate, metadata);

    EncounterPlanDto encounter;
    await using (var reader = await cmd.ExecuteReaderAsync())
    {
        await reader.ReadAsync();
        encounter = ReadEncounterPlan(reader);
    }

    var document = await CreateEncounterMemoryDocument(ToMemoryEncounter(encounter), request, clientOwnerId, db);
    var client = httpClientFactory.CreateClient("ai-worker");
    var ingestResponse = await client.PostAsJsonAsync("/ai/ingest-document", new AiWorkerIngestDocumentRequest(
        document.Id,
        document.CampaignId,
        document.SourceType,
        document.Title,
        document.Content ?? string.Empty,
        document.Metadata,
        clientOwnerId));

    if (!ingestResponse.IsSuccessStatusCode)
    {
        var error = await ingestResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI encounter memory ingestion failed", error), statusCode: 502);
    }

    return Results.Ok(new { id = encounter.Id, encounter, memoryDocumentId = document.Id });
});

app.MapPut("/api/campaigns/{campaignId:guid}/encounters/{encounterId:guid}", async (Guid campaignId, Guid encounterId, SaveEncounterRequest request, NpgsqlDataSource db, ICurrentClientService currentClient, IHttpClientFactory httpClientFactory) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var title = EncounterTitle(request);
    if (string.IsNullOrWhiteSpace(title))
    {
        return Results.BadRequest(new { error = "Encounter name is required." });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (request.SessionId is Guid sessionId && !await SessionBelongsToCampaignClient(sessionId, campaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
    }

    var status = NormalizeEncounterStatus(request.Status) ?? "planned";
    var monstersJson = EncounterMonsterJson(request);
    var hazardsJson = JsonArrayFromElements(request.Hazards);
    var hooksJson = EncounterHooksJson(request);
    var party = await LoadParty(campaignId, clientOwnerId, db);
    var difficultyEstimate = BuildEncounterDifficultyEstimate(party, request.Monsters);
    var metadata = BuildEncounterMetadata(clientOwnerId, request, difficultyEstimate);

    const string sql = """
        UPDATE encounters
        SET session_id = @sessionId,
            title = @title,
            description = @description,
            environment = @environment,
            objective = @objective,
            difficulty_target = @difficultyTarget,
            status = @status,
            summary = @summary,
            notes = @notes,
            monsters = @monsters,
            hazards = @hazards,
            treasure_notes = @treasureNotes,
            tactics = @tactics,
            hooks = @hooks,
            difficulty_estimate = @difficultyEstimate,
            metadata = metadata || @metadata,
            updated_at = now()
        WHERE id = @encounterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        RETURNING id, campaign_id, session_id, title, description, environment, objective, difficulty_target, status,
                  summary, outcome, notes, monsters, hazards, treasure_notes, tactics, hooks, difficulty_estimate,
                  active_combat_id, metadata, created_at, updated_at, archived_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("encounterId", encounterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionId", (object?)request.SessionId ?? DBNull.Value);
    cmd.Parameters.AddWithValue("title", title);
    AddEncounterPlanParameters(cmd, request, status, monstersJson, hazardsJson, hooksJson, difficultyEstimate, metadata);

    EncounterPlanDto encounter;
    await using (var reader = await cmd.ExecuteReaderAsync())
    {
        if (!await reader.ReadAsync())
        {
            return Results.NotFound(new { error = "Encounter not found." });
        }
        encounter = ReadEncounterPlan(reader);
    }

    var document = await CreateEncounterMemoryDocument(ToMemoryEncounter(encounter), request, clientOwnerId, db);
    var client = httpClientFactory.CreateClient("ai-worker");
    var ingestResponse = await client.PostAsJsonAsync("/ai/ingest-document", new AiWorkerIngestDocumentRequest(
        document.Id,
        document.CampaignId,
        document.SourceType,
        document.Title,
        document.Content ?? string.Empty,
        document.Metadata,
        clientOwnerId));

    if (!ingestResponse.IsSuccessStatusCode)
    {
        var error = await ingestResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI encounter memory ingestion failed", error), statusCode: 502);
    }

    return Results.Ok(new { id = encounter.Id, encounter, memoryDocumentId = document.Id });
});

app.MapDelete("/api/campaigns/{campaignId:guid}/encounters/{encounterId:guid}", async (Guid campaignId, Guid encounterId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();

    const string deleteEncounterSql = """
        DELETE FROM encounters
        WHERE id = @encounterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;

    await using (var deleteEncounterCmd = new NpgsqlCommand(deleteEncounterSql, connection, transaction))
    {
        deleteEncounterCmd.Parameters.AddWithValue("encounterId", encounterId);
        deleteEncounterCmd.Parameters.AddWithValue("campaignId", campaignId);
        deleteEncounterCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        var deleted = await deleteEncounterCmd.ExecuteNonQueryAsync();
        if (deleted == 0)
        {
            return Results.NotFound(new { error = "Encounter not found." });
        }
    }

    const string matchingDocumentsSql = """
        SELECT id
        FROM knowledge_documents
        WHERE campaign_id = @campaignId
          AND source_type = 'campaign_memory'
          AND metadata->>'clientOwnerId' = @clientOwnerId
          AND metadata->>'memoryType' = 'encounter'
          AND metadata->>'encounterId' = @encounterIdText
        """;

    const string deleteChunksSql = $"""
        DELETE FROM knowledge_chunks
        WHERE document_id IN ({matchingDocumentsSql})
        """;

    await using (var deleteChunksCmd = new NpgsqlCommand(deleteChunksSql, connection, transaction))
    {
        deleteChunksCmd.Parameters.AddWithValue("campaignId", campaignId);
        deleteChunksCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        deleteChunksCmd.Parameters.AddWithValue("encounterIdText", encounterId.ToString());
        await deleteChunksCmd.ExecuteNonQueryAsync();
    }

    const string deleteDocumentsSql = $"""
        DELETE FROM knowledge_documents
        WHERE id IN ({matchingDocumentsSql})
        """;

    await using (var deleteDocumentsCmd = new NpgsqlCommand(deleteDocumentsSql, connection, transaction))
    {
        deleteDocumentsCmd.Parameters.AddWithValue("campaignId", campaignId);
        deleteDocumentsCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        deleteDocumentsCmd.Parameters.AddWithValue("encounterIdText", encounterId.ToString());
        await deleteDocumentsCmd.ExecuteNonQueryAsync();
    }

    await transaction.CommitAsync();
    return Results.NoContent();
});

app.MapPost("/api/campaigns/{campaignId:guid}/encounters/{encounterId:guid}/start-combat", async (Guid campaignId, Guid encounterId, StartEncounterCombatRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var encounter = await LoadEncounterPlan(encounterId, campaignId, clientOwnerId, db);
    if (encounter is null)
    {
        return Results.NotFound(new { error = "Encounter not found." });
    }
    if (encounter.Status == "completed")
    {
        return Results.BadRequest(new { error = "Completed encounters cannot be started again." });
    }

    var sessionId = request.SessionId ?? encounter.SessionId;
    if (sessionId is Guid requestedSessionId && !await SessionBelongsToCampaignClient(requestedSessionId, campaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "sessionId must belong to this campaign and client." });
    }

    var existing = await LoadActiveCombat(campaignId, sessionId, clientOwnerId, db);
    if (existing is not null)
    {
        if (encounter.ActiveCombatId == existing.Id || MetadataText(existing.Metadata, "encounterId") == encounter.Id.ToString())
        {
            return Results.Ok(existing);
        }
        return Results.BadRequest(new { error = "End the current active combat before starting this encounter." });
    }

    List<PartyCharacterDto> party = request.IncludeParty == false ? [] : await LoadParty(campaignId, clientOwnerId, db);
    var combat = await StartCombatFromEncounter(encounter, sessionId, party, clientOwnerId, db);
    return Results.Ok(combat);
});

app.MapPost("/api/campaigns/{campaignId:guid}/encounters/{encounterId:guid}/monsters", async (Guid campaignId, Guid encounterId, AddMonsterToEncounterRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }
    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var encounter = await LoadEncounterPlan(encounterId, campaignId, clientOwnerId, db);
    if (encounter is null)
    {
        return Results.NotFound(new { error = "Encounter not found." });
    }
    var monster = await LoadRulesMonster(db, request.MonsterSlug, request.Ruleset, request.Version);
    if (monster is null)
    {
        return Results.NotFound(new { error = "SRD monster not found." });
    }

    var updatedMonsters = AppendEncounterMonster(encounter.Monsters, monster, request);
    var party = await LoadParty(campaignId, clientOwnerId, db);
    var difficultyEstimate = BuildEncounterDifficultyEstimate(party, JsonSerializer.Deserialize<JsonElement[]>(updatedMonsters) ?? []);
    const string sql = """
        UPDATE encounters
        SET monsters = @monsters,
            difficulty_estimate = @difficultyEstimate,
            metadata = metadata || jsonb_build_object('Monsters', CAST(@monsters AS jsonb), 'DifficultyEstimate', CAST(@difficultyEstimate AS jsonb)),
            updated_at = now()
        WHERE id = @encounterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("encounterId", encounterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.Add(new NpgsqlParameter("monsters", NpgsqlDbType.Jsonb) { Value = updatedMonsters });
    cmd.Parameters.Add(new NpgsqlParameter("difficultyEstimate", NpgsqlDbType.Jsonb) { Value = JsonSerializer.Serialize(difficultyEstimate) });
    await cmd.ExecuteNonQueryAsync();
    return Results.Ok(await LoadEncounterPlan(encounterId, campaignId, clientOwnerId, db));
});

app.MapGet("/api/campaigns/{campaignId:guid}/combat/active", async (Guid campaignId, Guid? sessionId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    if (sessionId is Guid requestedSessionId)
    {
        var session = await LoadSession(requestedSessionId, clientOwnerId, db);
        if (session is null || session.CampaignId != campaignId)
        {
            return Results.BadRequest(new { error = "Session must belong to this campaign and browser profile." });
        }
    }

    var combat = await LoadActiveCombat(campaignId, sessionId, clientOwnerId, db);
    return combat is null ? Results.NoContent() : Results.Ok(combat);
});

app.MapPost("/api/campaigns/{campaignId:guid}/combat", async (Guid campaignId, StartCombatRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (await LoadCampaign(campaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    if (request.SessionId is Guid sessionId)
    {
        var session = await LoadSession(sessionId, clientOwnerId, db);
        if (session is null || session.CampaignId != campaignId)
        {
            return Results.BadRequest(new { error = "Session must belong to this campaign and browser profile." });
        }
    }

    var existing = await LoadActiveCombat(campaignId, request.SessionId, clientOwnerId, db);
    if (existing is not null)
    {
        return Results.Ok(existing);
    }

    const string sql = """
        INSERT INTO combats (campaign_id, client_owner_id, session_id, name, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @name, @metadata)
        RETURNING id
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionId", (object?)request.SessionId ?? DBNull.Value);
    cmd.Parameters.AddWithValue("name", string.IsNullOrWhiteSpace(request.Name) ? "Active Combat" : request.Name.Trim());
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new { clientOwnerId, source = "combat_command_center" })
    });
    var combatId = (Guid)(await cmd.ExecuteScalarAsync())!;
    return Results.Created($"/api/combats/{combatId}", await LoadCombat(combatId, clientOwnerId, db));
});

app.MapPost("/api/campaigns/{campaignId:guid}/combats/{combatId:guid}/monsters", async (Guid campaignId, Guid combatId, AddMonsterToCombatRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var combat = await LoadCombat(combatId, clientOwnerId, db);
    if (combat is null || combat.CampaignId != campaignId || combat.EndedAt is not null)
    {
        return Results.NotFound(new { error = "Active combat not found." });
    }
    var monster = await LoadRulesMonster(db, request.MonsterSlug, request.Ruleset, request.Version);
    if (monster is null)
    {
        return Results.NotFound(new { error = "SRD monster not found." });
    }

    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();
    var quantity = Math.Clamp(request.Quantity ?? 1, 1, 50);
    var startOrder = combat.Combatants.Count == 0 ? 0 : combat.Combatants.Max(item => item.TurnOrder) + 1;
    for (var index = 1; index <= quantity; index++)
    {
        await InsertEncounterCombatant(connection, transaction, combatId, startOrder + index - 1, MonsterCombatantSeed(monster, quantity, index, request));
    }
    await transaction.CommitAsync();
    return Results.Ok(await LoadCombat(combatId, clientOwnerId, db));
});

app.MapPost("/api/combats/{combatId:guid}/combatants", async (Guid combatId, SaveCombatantRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var combat = await LoadCombat(combatId, clientOwnerId, db);
    if (combat is null || combat.EndedAt is not null)
    {
        return Results.NotFound(new { error = "Active combat not found." });
    }

    var validationError = ValidateCombatantInput(request);
    if (validationError is not null)
    {
        return Results.BadRequest(new { error = validationError });
    }
    if (!await CombatantSourceBelongsToScope(request, combat.CampaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "Party member source must belong to this campaign and browser profile." });
    }

    const string sql = """
        INSERT INTO combatants
          (combat_id, combatant_type, name, initiative, turn_order, hp_current, hp_max, temp_hp,
           armor_class, conditions, concentrating, concentration_effect, concentration_status, concentration_ended_at,
           death_save_successes, death_save_failures, death_save_state, notes, source_type, source_id, source_metadata)
        VALUES
          (@combatId, @combatantType, @name, @initiative,
           (SELECT COALESCE(max(turn_order), -1) + 1 FROM combatants WHERE combat_id = @combatId),
           @hpCurrent, @hpMax, @tempHp, @armorClass, @conditions, @concentrating, @concentrationEffect, @concentrationStatus, @concentrationEndedAt,
           @deathSaveSuccesses, @deathSaveFailures, @deathSaveState, @notes, @sourceType, @sourceId, @sourceMetadata)
        RETURNING id
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatId", combatId);
    AddCombatantParameters(cmd, request);
    await cmd.ExecuteScalarAsync();
    return Results.Created($"/api/combats/{combatId}/combatants", await LoadCombat(combatId, clientOwnerId, db));
});

app.MapPut("/api/combatants/{combatantId:guid}", async (Guid combatantId, SaveCombatantRequest request, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var combat = await LoadCombatByCombatant(combatantId, clientOwnerId, db);
    if (combat is null || combat.EndedAt is not null)
    {
        return Results.NotFound(new { error = "Active combatant not found." });
    }

    var validationError = ValidateCombatantInput(request);
    if (validationError is not null)
    {
        return Results.BadRequest(new { error = validationError });
    }
    if (!await CombatantSourceBelongsToScope(request, combat.CampaignId, clientOwnerId, db))
    {
        return Results.BadRequest(new { error = "Party member source must belong to this campaign and browser profile." });
    }

    const string sql = """
        UPDATE combatants
        SET combatant_type = @combatantType,
            name = @name,
            initiative = @initiative,
            hp_current = @hpCurrent,
            hp_max = @hpMax,
            temp_hp = @tempHp,
            armor_class = @armorClass,
            conditions = @conditions,
            concentrating = @concentrating,
            concentration_effect = @concentrationEffect,
            concentration_status = @concentrationStatus,
            concentration_ended_at = @concentrationEndedAt,
            death_save_successes = @deathSaveSuccesses,
            death_save_failures = @deathSaveFailures,
            death_save_state = @deathSaveState,
            notes = @notes,
            source_type = @sourceType,
            source_id = @sourceId,
            source_metadata = @sourceMetadata,
            updated_at = now()
        WHERE id = @combatantId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatantId", combatantId);
    AddCombatantParameters(cmd, request);
    await cmd.ExecuteNonQueryAsync();
    return Results.Ok(await LoadCombat(combat.Id, clientOwnerId, db));
});

app.MapPost("/api/combats/{combatId:guid}/next-turn", async (Guid combatId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var combat = await AdvanceCombatTurn(combatId, clientOwnerId, db, 1);
    return combat is null ? Results.NotFound(new { error = "Active combat not found." }) : Results.Ok(combat);
});

app.MapPost("/api/combats/{combatId:guid}/previous-turn", async (Guid combatId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var combat = await AdvanceCombatTurn(combatId, clientOwnerId, db, -1);
    return combat is null ? Results.NotFound(new { error = "Active combat not found." }) : Results.Ok(combat);
});

app.MapPost("/api/combats/{combatId:guid}/end", async (Guid combatId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    const string sql = """
        UPDATE combats
        SET ended_at = now(), updated_at = now()
        WHERE id = @combatId
          AND client_owner_id = @clientOwnerId
          AND ended_at IS NULL
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatId", combatId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var updated = await cmd.ExecuteNonQueryAsync();
    return updated == 0 ? Results.NotFound(new { error = "Active combat not found." }) : Results.Ok(await LoadCombat(combatId, clientOwnerId, db));
});

app.MapPost("/api/campaigns/{campaignId:guid}/documents/upload", async (Guid campaignId, UploadDocumentRequest request, NpgsqlDataSource db) =>
{
    if (!TryPrepareUploadDocument(request, out var upload, out var validationError))
    {
        return Results.BadRequest(new { error = validationError });
    }

    var campaign = await LoadCampaign(campaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    const string sql = """
        INSERT INTO knowledge_documents (campaign_id, source_type, title, original_filename, content, metadata)
        VALUES (@campaignId, @sourceType, @title, @originalFilename, @content, '{"status":"uploaded"}'::jsonb || @metadata)
        RETURNING id, campaign_id, source_type, title, original_filename, content, metadata, created_at,
          (SELECT count(*)::int FROM knowledge_chunks WHERE document_id = knowledge_documents.id) AS chunk_count
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("sourceType", upload.SourceType);
    cmd.Parameters.AddWithValue("title", upload.Title);
    cmd.Parameters.AddWithValue("originalFilename", (object?)upload.OriginalFilename ?? DBNull.Value);
    cmd.Parameters.AddWithValue("content", upload.Content);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = request.Metadata.HasValue ? request.Metadata.Value.GetRawText() : "{}"
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return Results.Created($"/api/documents/{reader.GetGuid(0)}", ReadDocument(reader, includeContent: false));
});

app.MapGet("/api/campaigns/{campaignId:guid}/documents", async (Guid campaignId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    const string sql = """
        SELECT kd.id, kd.campaign_id, kd.source_type, kd.title, kd.original_filename, kd.content, kd.metadata, kd.created_at,
          count(kc.id)::int AS chunk_count
        FROM knowledge_documents kd
        LEFT JOIN knowledge_chunks kc ON kc.document_id = kd.id
        WHERE kd.campaign_id = @campaignId
          AND (kd.source_type <> 'campaign_memory' OR kd.metadata->>'clientOwnerId' = @clientOwnerId)
        GROUP BY kd.id
        ORDER BY kd.created_at DESC
        """;

    var documents = new List<DocumentDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        documents.Add(ReadDocument(reader, includeContent: false));
    }

    return Results.Ok(documents);
});

app.MapPost("/api/documents/{documentId:guid}/ingest", async (Guid documentId, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var document = await LoadDocument(documentId, db);
    if (document is null)
    {
        return Results.NotFound(new { error = "Document not found." });
    }
    if (document.CampaignId is Guid documentCampaignId && await LoadCampaign(documentCampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }
    if (document.SourceType == "campaign_memory" && !MetadataClientOwnerMatches(document.Metadata, clientOwnerId))
    {
        return Results.NotFound(new { error = "Document not found." });
    }

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/ai/ingest-document", new AiWorkerIngestDocumentRequest(
        document.Id,
        document.CampaignId,
        document.SourceType,
        document.Title,
        document.Content ?? string.Empty,
        document.Metadata,
        document.SourceType == "campaign_memory" ? clientOwnerId : null));

    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        var statusCode = workerResponse.StatusCode == System.Net.HttpStatusCode.BadRequest ? 400 : 502;
        return Results.Problem(FriendlyWorkerError("Campaign knowledge setup failed", error), statusCode: statusCode);
    }

    var result = await workerResponse.Content.ReadFromJsonAsync<IngestDocumentResponse>();
    return Results.Ok(result);
});

app.MapDelete("/api/documents/{documentId:guid}", async (Guid documentId, NpgsqlDataSource db, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out _, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var document = await LoadDocument(documentId, db);
    if (document is null)
    {
        return Results.NotFound(new { error = "Document not found." });
    }
    if (document.CampaignId is Guid documentCampaignId && await LoadCampaign(documentCampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    if (document.SourceType == "campaign_memory")
    {
        return Results.BadRequest(new { error = "Session memory documents cannot be deleted from Campaign Knowledge." });
    }

    const string sql = """
        DELETE FROM knowledge_documents
        WHERE id = @documentId
          AND source_type <> 'campaign_memory'
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("documentId", documentId);
    var deleted = await cmd.ExecuteNonQueryAsync();
    return deleted > 0 ? Results.NoContent() : Results.NotFound(new { error = "Document not found." });
});

app.MapPost("/api/chat", async (ChatRequest request, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient, HttpContext httpContext) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (request.CampaignId == Guid.Empty || string.IsNullOrWhiteSpace(request.Message))
    {
        return Results.BadRequest(new { error = "campaignId and message are required." });
    }

    var campaign = await LoadCampaign(request.CampaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    if (request.ConversationId is Guid requestedConversationId && !await ConversationBelongsToCampaign(requestedConversationId, request.CampaignId, db))
    {
        return Results.BadRequest(new { error = "conversationId must belong to this campaign." });
    }

    await EnsureDemoClientSeed(db, request.CampaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    SessionDto? session = null;
    if (request.SessionId is Guid sessionId)
    {
        session = await LoadSession(sessionId, clientOwnerId, db);
        if (session is null || session.CampaignId != request.CampaignId)
        {
            return Results.NotFound(new { error = "Session not found." });
        }
    }

    IReadOnlyList<PartyCharacterDto> party = request.Context.UsePartyInfo
        ? await LoadParty(request.CampaignId, clientOwnerId, db)
        : Array.Empty<PartyCharacterDto>();
    IReadOnlyList<ContinuityRecordDto> continuity = request.Context.UseCampaignMemory
        ? await LoadContinuityContext(request.CampaignId, clientOwnerId, db)
        : Array.Empty<ContinuityRecordDto>();
    var activeCombat = await LoadActiveCombat(request.CampaignId, request.SessionId, clientOwnerId, db);
    var conversationId = request.ConversationId ?? await CreateConversation(request.CampaignId, request.Message, db);
    await StoreMessage(conversationId, "user", request.Mode, request.Message, new { request.Context }, db);

    var workerRequest = new AiWorkerChatRequest(
        request.CampaignId,
        conversationId,
        request.Message,
        request.Mode,
        clientOwnerId,
        request.Context,
        campaign,
        party,
        session,
        activeCombat,
        continuity);

    var requestAborted = httpContext.RequestAborted;
    var client = httpClientFactory.CreateClient("ai-worker");
    HttpResponseMessage workerResponse;
    try
    {
        workerResponse = await client.PostAsJsonAsync("/ai/chat", workerRequest, requestAborted);
    }
    catch (OperationCanceledException) when (requestAborted.IsCancellationRequested)
    {
        return Results.StatusCode(499);
    }
    catch (OperationCanceledException)
    {
        return Results.Problem(
            "DNDMind is still waiting on the AI worker. Please try again in a moment, or restart the API and worker if Vertex is stuck.",
            statusCode: StatusCodes.Status504GatewayTimeout);
    }

    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync(requestAborted);
        return Results.Problem(FriendlyWorkerError("AI request failed", error), statusCode: 502);
    }

    var chatResponse = await workerResponse.Content.ReadFromJsonAsync<ChatResponse>(cancellationToken: requestAborted);
    if (chatResponse is null)
    {
        return Results.Problem("DNDMind could not get an AI response just now. Please try again in a moment.", statusCode: 502);
    }

    var response = chatResponse with { ConversationId = conversationId };
    await StoreMessage(conversationId, "assistant", response.Mode, response.Answer, new
    {
        response.Citations,
        response.ToolCalls,
        response.StructuredOutput,
        response.SuggestedActions
    }, db);
    await StoreToolCalls(conversationId, response.ToolCalls, db);

    return Results.Ok(response);
});

app.MapPost("/api/rules/search", async (RulesSearchRequest request, IHttpClientFactory httpClientFactory) =>
{
    if (string.IsNullOrWhiteSpace(request.Query))
    {
        return Results.BadRequest(new { error = "query is required." });
    }

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/rules/search", request);
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        var statusCode = workerResponse.StatusCode == System.Net.HttpStatusCode.BadRequest ? 400 : 502;
        return Results.Problem(FriendlyWorkerError("Rules search failed", error), statusCode: statusCode);
    }

    var response = await workerResponse.Content.ReadFromJsonAsync<RulesSearchResponse>();
    return response is null
        ? Results.Problem("DNDMind could not search the rules corpus just now. Please try again in a moment.", statusCode: 502)
        : Results.Ok(response);
});

app.MapPost("/api/rules/ingest", async (RulesIngestRequest request, IHttpClientFactory httpClientFactory) =>
{
    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/rules/ingest", request);
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        var statusCode = workerResponse.StatusCode == System.Net.HttpStatusCode.BadRequest ? 400 : 502;
        return Results.Problem(FriendlyWorkerError("Rules ingestion failed", error), statusCode: statusCode);
    }

    var response = await workerResponse.Content.ReadFromJsonAsync<RulesIngestResponse>();
    return response is null
        ? Results.Problem("DNDMind could not ingest the SRD rules corpus just now. Please try again in a moment.", statusCode: 502)
        : Results.Ok(response);
});

app.MapGet("/api/rules/entities", async (string? ruleset, string? version, string? type, string? entityType, string? q, NpgsqlDataSource db) =>
{
    var entities = await LoadRulesEntities(db, ruleset, version, entityType ?? type, q, null, 80);
    return Results.Ok(entities);
});

app.MapGet("/api/rules/monsters", async (string? q, string? challengeRatingMin, string? challengeRatingMax, string? type, string? size, string? ruleset, string? version, NpgsqlDataSource db) =>
{
    var monsters = await LoadRulesMonsters(db, new MonsterSearchQuery(q, challengeRatingMin, challengeRatingMax, type, size, ruleset, version), null, 80);
    return Results.Ok(monsters);
});

app.MapGet("/api/rules/monsters/{slug}", async (string slug, string? ruleset, string? version, NpgsqlDataSource db) =>
{
    var monster = await LoadRulesMonster(db, slug, ruleset, version);
    return monster is null ? Results.NotFound(new { error = "SRD monster not found." }) : Results.Ok(monster);
});

app.MapGet("/api/rules/entities/{slug}", async (string slug, string? ruleset, string? version, string? type, string? entityType, NpgsqlDataSource db) =>
{
    var entities = await LoadRulesEntities(db, ruleset, version, entityType ?? type, null, slug, 1);
    return entities.Count == 0 ? Results.NotFound(new { error = "Rule entity not found." }) : Results.Ok(entities[0]);
});

app.MapGet("/api/rules/conditions", async (string? ruleset, string? version, string? q, NpgsqlDataSource db) =>
{
    var entities = await LoadRulesEntities(db, ruleset, version, "condition", q, null, 80);
    return Results.Ok(entities);
});

app.MapGet("/api/rules/actions", async (string? ruleset, string? version, string? q, NpgsqlDataSource db) =>
{
    var entities = await LoadRulesEntities(db, ruleset, version, "action,bonus_action,reaction", q, null, 80);
    return Results.Ok(entities);
});

app.MapPost("/api/campaigns/{campaignId:guid}/recap", async (Guid campaignId, CampaignRecapRequest request, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var campaign = await LoadCampaign(campaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await EnsureDemoClientSeed(db, campaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    SessionDto? session = null;
    if (request.SessionId is Guid sessionId)
    {
        session = await LoadSession(sessionId, clientOwnerId, db);
        if (session is null || session.CampaignId != campaignId)
        {
            return Results.NotFound(new { error = "Session not found." });
        }
    }

    var activeSessionTitle = CompactText(request.ActiveSessionTitle, 200);
    var activeSessionRawNotes = CompactText(request.ActiveSessionRawNotes, 8000);
    var activeSessionSummary = CompactText(request.ActiveSessionSummary, 4000);

    var workerRequest = new AiWorkerCampaignRecapRequest(
        campaignId,
        campaign.Name,
        clientOwnerId,
        string.IsNullOrWhiteSpace(activeSessionTitle) ? session?.Title : activeSessionTitle,
        string.IsNullOrWhiteSpace(activeSessionRawNotes) ? session?.RawNotes : activeSessionRawNotes,
        string.IsNullOrWhiteSpace(activeSessionSummary) ? session?.Summary : activeSessionSummary);

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/ai/campaign-recap", workerRequest);
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI campaign recap failed", error), statusCode: 502);
    }

    var recapResponse = await workerResponse.Content.ReadFromJsonAsync<CampaignRecapResponse>();
    if (recapResponse is null)
    {
        return Results.Problem("DNDMind could not narrate the campaign recap just now. Please try again in a moment.", statusCode: 502);
    }

    return Results.Ok(recapResponse);
});

app.MapPost("/api/prompt-suggestions", async (PromptSuggestionRequest request, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (request.CampaignId == Guid.Empty)
    {
        return Results.BadRequest(new { error = "campaignId is required." });
    }

    var normalizedMode = NormalizePromptSuggestionMode(request.Mode);
    if (normalizedMode is null)
    {
        return Results.BadRequest(new { error = "mode must be auto, rules, npc, character, encounter, recap, or summarize." });
    }

    var campaign = await LoadCampaign(request.CampaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    await EnsureDemoClientSeed(db, request.CampaignId, clientOwnerId, demoCampaignId, DemoClientOwnerId);

    SessionDto? session = null;
    if (request.SessionId is Guid sessionId)
    {
        session = await LoadSession(sessionId, clientOwnerId, db);
        if (session is null || session.CampaignId != request.CampaignId)
        {
            return Results.NotFound(new { error = "Session not found." });
        }
    }

    var party = await LoadParty(request.CampaignId, clientOwnerId, db);
    var memory = await LoadCampaignMemory(request.CampaignId, clientOwnerId, db);
    var workerRequest = new AiWorkerPromptSuggestionRequest(
        request.CampaignId,
        request.SessionId,
        normalizedMode,
        request.CurrentInput,
        clientOwnerId,
        campaign,
        party,
        session,
        memory);

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/prompt-suggestions", workerRequest);
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI prompt suggestion failed", error), statusCode: 502);
    }

    var suggestion = await workerResponse.Content.ReadFromJsonAsync<PromptSuggestionResponse>();
    return suggestion is null
        ? Results.Problem("DNDMind could not draft a prompt suggestion just now. Please try again in a moment.", statusCode: 502)
        : Results.Ok(suggestion);
});

app.MapPost("/api/images/generate", async (ImageGenerationRequest request, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (request.CampaignId == Guid.Empty)
    {
        return Results.BadRequest(new { error = "campaignId is required." });
    }

    var outputType = NormalizeStructuredImageOutputType(request.StructuredOutputType);
    if (outputType is null)
    {
        return Results.BadRequest(new { error = "structuredOutputType must be npc, character, or encounter." });
    }

    var stylePreset = NormalizeImageStylePreset(request.StylePreset);
    if (stylePreset is null || !ImageStylePresetAllowedForOutputType(outputType, stylePreset))
    {
        return Results.BadRequest(new { error = ImageStylePresetErrorMessage(outputType) });
    }

    var campaign = await LoadCampaign(request.CampaignId, db);
    if (campaign is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    if (request.ConversationId is Guid conversationId && !await ConversationBelongsToCampaign(conversationId, request.CampaignId, db))
    {
        return Results.BadRequest(new { error = "conversationId must belong to this campaign." });
    }

    var workerRequest = new AiWorkerImageGenerationRequest(
        request.CampaignId,
        request.ConversationId,
        outputType,
        request.StructuredOutputData,
        stylePreset,
        clientOwnerId);

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/images/generate", workerRequest);
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI image generation failed", error), statusCode: 502);
    }

    var image = await workerResponse.Content.ReadFromJsonAsync<ImageGenerationResponse>();
    return image is null
        ? Results.Problem("DNDMind could not generate an image just now. Please try again in a moment.", statusCode: 502)
        : Results.Ok(image);
});

app.MapPost("/api/tools/execute", async (ToolExecuteRequest request, NpgsqlDataSource db, IHttpClientFactory httpClientFactory, ICurrentClientService currentClient) =>
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    if (string.IsNullOrWhiteSpace(request.ToolName))
    {
        return Results.BadRequest(new { error = "toolName is required." });
    }
    if (request.CampaignId is Guid toolCampaignId && await LoadCampaign(toolCampaignId, db) is null)
    {
        return Results.NotFound(new { error = "Campaign not found." });
    }

    var conversationScopeValidated = false;
    if (request.ConversationId is Guid toolConversationId && request.CampaignId is Guid toolConversationCampaignId)
    {
        if (!await ConversationBelongsToCampaign(toolConversationId, toolConversationCampaignId, db))
        {
            return Results.BadRequest(new { error = "conversationId must belong to this campaign." });
        }
        conversationScopeValidated = true;
    }

    var client = httpClientFactory.CreateClient("ai-worker");
    var workerResponse = await client.PostAsJsonAsync("/ai/tools/execute", new AiWorkerToolExecuteRequest(
        request.CampaignId,
        request.ConversationId,
        request.ToolName,
        request.Arguments,
        clientOwnerId));
    if (!workerResponse.IsSuccessStatusCode)
    {
        var error = await workerResponse.Content.ReadAsStringAsync();
        return Results.Problem(FriendlyWorkerError("AI tool execution failed", error), statusCode: 502);
    }

    var toolResponse = await workerResponse.Content.ReadFromJsonAsync<ToolExecuteResponse>();
    if (toolResponse is null)
    {
        return Results.Problem("DNDMind could not complete that action just now. Please try again in a moment.", statusCode: 502);
    }

    if (request.ConversationId is not null && conversationScopeValidated)
    {
        await StoreToolCall(request.ConversationId.Value, toolResponse.ToolName, toolResponse.Arguments, toolResponse.Result, toolResponse.Success, toolResponse.Error, db);
    }

    return Results.Ok(toolResponse);
});

app.Run();

static async Task EnsureRagSchema(NpgsqlDataSource db)
{
    const string sql = """
        CREATE EXTENSION IF NOT EXISTS vector;
        CREATE EXTENSION IF NOT EXISTS pgcrypto;

        CREATE OR REPLACE FUNCTION set_updated_at()
        RETURNS trigger AS $$
        BEGIN
          NEW.updated_at = now();
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        ALTER TABLE knowledge_documents
        ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '';

        ALTER TABLE campaigns
        ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

        ALTER TABLE sessions
        ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

        ALTER TABLE sessions
        ADD COLUMN IF NOT EXISTS client_owner_id text;

        ALTER TABLE sessions
        ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'private';

        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'class_name') THEN
            ALTER TABLE party_characters ALTER COLUMN class_name DROP NOT NULL;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'race') THEN
            ALTER TABLE party_characters ALTER COLUMN race DROP NOT NULL;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'hp_current') THEN
            ALTER TABLE party_characters ALTER COLUMN hp_current DROP NOT NULL;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'hp_max') THEN
            ALTER TABLE party_characters ALTER COLUMN hp_max DROP NOT NULL;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'armor_class') THEN
            ALTER TABLE party_characters ALTER COLUMN armor_class DROP NOT NULL;
          END IF;
        END $$;

        ALTER TABLE party_characters
        ADD COLUMN IF NOT EXISTS client_owner_id text,
        ADD COLUMN IF NOT EXISTS player_name text NULL,
        ADD COLUMN IF NOT EXISTS ancestry text NULL,
        ADD COLUMN IF NOT EXISTS class_summary text NULL,
        ADD COLUMN IF NOT EXISTS temp_hp int NULL,
        ADD COLUMN IF NOT EXISTS initiative_modifier int NULL,
        ADD COLUMN IF NOT EXISTS passive_perception int NULL,
        ADD COLUMN IF NOT EXISTS passive_insight int NULL,
        ADD COLUMN IF NOT EXISTS passive_investigation int NULL,
        ADD COLUMN IF NOT EXISTS saving_throw_proficiencies text[] NULL,
        ADD COLUMN IF NOT EXISTS skill_proficiencies text[] NULL,
        ADD COLUMN IF NOT EXISTS languages text[] NULL,
        ADD COLUMN IF NOT EXISTS senses text[] NULL,
        ADD COLUMN IF NOT EXISTS speed text NULL,
        ADD COLUMN IF NOT EXISTS spellcasting text NULL,
        ADD COLUMN IF NOT EXISTS limited_resources jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS conditions text[] NULL,
        ADD COLUMN IF NOT EXISTS death_save_successes int NULL,
        ADD COLUMN IF NOT EXISTS death_save_failures int NULL,
        ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'class_name') THEN
            EXECUTE 'UPDATE party_characters SET class_summary = COALESCE(class_summary, class_name) WHERE class_summary IS NULL';
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'party_characters' AND column_name = 'race') THEN
            EXECUTE 'UPDATE party_characters SET ancestry = COALESCE(ancestry, race) WHERE ancestry IS NULL';
          END IF;
        END $$;

        UPDATE sessions
        SET client_owner_id = 'dndmind-demo-client'
        WHERE client_owner_id IS NULL;

        ALTER TABLE sessions
        ALTER COLUMN client_owner_id SET NOT NULL;

        CREATE TABLE IF NOT EXISTS npcs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          name text NOT NULL,
          role text NULL,
          description text NULL,
          disposition text NULL,
          last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT npcs_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name)
        );

        CREATE TABLE IF NOT EXISTS quests (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          title text NOT NULL,
          status text NOT NULL DEFAULT 'open',
          description text NULL,
          last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT quests_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title)
        );

        CREATE TABLE IF NOT EXISTS locations (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          name text NOT NULL,
          description text NULL,
          location_type text NULL,
          last_seen_session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT locations_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name)
        );

        CREATE TABLE IF NOT EXISTS encounters (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          title text NOT NULL,
          description text NULL,
          environment text NULL,
          objective text NULL,
          difficulty_target text NULL,
          status text NOT NULL DEFAULT 'planned',
          summary text NULL,
          outcome text NULL,
          notes text NULL,
          monsters jsonb NOT NULL DEFAULT '[]'::jsonb,
          hazards jsonb NOT NULL DEFAULT '[]'::jsonb,
          treasure_notes text NULL,
          tactics text NULL,
          hooks jsonb NOT NULL DEFAULT '[]'::jsonb,
          difficulty_estimate jsonb NOT NULL DEFAULT '{}'::jsonb,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          archived_at timestamptz NULL,
          CONSTRAINT encounters_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title)
        );

        CREATE TABLE IF NOT EXISTS combats (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          name text NOT NULL DEFAULT 'Active Combat',
          round_number int NOT NULL DEFAULT 1,
          current_turn_index int NOT NULL DEFAULT 0,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          started_at timestamptz NOT NULL DEFAULT now(),
          ended_at timestamptz NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS combatants (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          combat_id uuid NOT NULL REFERENCES combats(id) ON DELETE CASCADE,
          combatant_type text NOT NULL DEFAULT 'monster',
          name text NOT NULL,
          initiative int NULL,
          turn_order int NOT NULL DEFAULT 0,
          hp_current int NULL,
          hp_max int NULL,
          temp_hp int NULL,
          armor_class int NULL,
          conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
          concentrating boolean NOT NULL DEFAULT false,
          concentration_effect text NULL,
          concentration_status text NOT NULL DEFAULT 'none',
          concentration_ended_at timestamptz NULL,
          death_save_successes int NULL,
          death_save_failures int NULL,
          death_save_state text NULL,
          notes text NULL,
          source_type text NULL,
          source_id uuid NULL,
          source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS memory_events (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          event_type text NOT NULL,
          title text NOT NULL,
          description text NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS hooks (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          title text NOT NULL,
          description text NULL,
          status text NOT NULL DEFAULT 'open',
          resolution text NULL,
          related_entity_type text NULL,
          related_entity_name text NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT hooks_status_check CHECK (status IN ('open', 'rumor', 'lead', 'active', 'resolved', 'dropped'))
        );

        CREATE TABLE IF NOT EXISTS continuity_records (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          type text NOT NULL,
          title text NOT NULL,
          body text NOT NULL,
          status text NOT NULL DEFAULT 'proposed',
          occurred_at_text text NULL,
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          related_entity_type text NULL,
          related_entity_id uuid NULL,
          source_type text NOT NULL DEFAULT 'manual',
          source_ref text NULL,
          confidence numeric NULL,
          tags text[] NOT NULL DEFAULT ARRAY[]::text[],
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          archived_at timestamptz NULL,
          CONSTRAINT continuity_records_type_check CHECK (type IN ('fact', 'timeline_event', 'hook', 'rumor', 'theory', 'faction_development', 'retcon', 'contradiction')),
          CONSTRAINT continuity_records_status_check CHECK (status IN ('proposed', 'canon', 'contradicted', 'resolved', 'archived')),
          CONSTRAINT continuity_records_source_type_check CHECK (source_type IN ('manual', 'chat', 'session_summary', 'structured_card', 'import')),
          CONSTRAINT continuity_records_confidence_check CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1))
        );

        CREATE TABLE IF NOT EXISTS party_character_events (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
          client_owner_id text NOT NULL DEFAULT 'dndmind-demo-client',
          character_id uuid NOT NULL REFERENCES party_characters(id) ON DELETE CASCADE,
          event_type text NOT NULL,
          title text NULL,
          description text NULL,
          before_state jsonb NULL,
          after_state jsonb NULL,
          session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        ALTER TABLE npcs ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE quests ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE locations ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS description text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS environment text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS objective text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS difficulty_target text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'planned';
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS notes text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS monsters jsonb NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS hazards jsonb NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS treasure_notes text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS tactics text NULL;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS hooks jsonb NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS difficulty_estimate jsonb NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;
        ALTER TABLE memory_events ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS occurred_at_text text NULL;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS related_entity_type text NULL;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS related_entity_id uuid NULL;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS source_ref text NULL;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS confidence numeric NULL;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT ARRAY[]::text[];
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
        ALTER TABLE continuity_records ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE party_character_events ADD COLUMN IF NOT EXISTS client_owner_id text;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS session_id uuid NULL REFERENCES sessions(id) ON DELETE SET NULL;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Active Combat';
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS round_number int NOT NULL DEFAULT 1;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS current_turn_index int NOT NULL DEFAULT 0;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS ended_at timestamptz NULL;
        ALTER TABLE combats ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS combatant_type text NOT NULL DEFAULT 'monster';
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS initiative int NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS turn_order int NOT NULL DEFAULT 0;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS temp_hp int NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS concentrating boolean NOT NULL DEFAULT false;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS concentration_effect text NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS concentration_status text NOT NULL DEFAULT 'none';
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS concentration_ended_at timestamptz NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS death_save_successes int NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS death_save_failures int NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS death_save_state text NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS source_type text NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS source_id uuid NULL;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE combatants ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
        ALTER TABLE encounters ADD COLUMN IF NOT EXISTS active_combat_id uuid NULL REFERENCES combats(id) ON DELETE SET NULL;

        UPDATE npcs SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE quests SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE locations SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE encounters SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE encounters SET status = COALESCE(NULLIF(status, ''), 'planned') WHERE status IS NULL OR status = '';
        UPDATE encounters SET tactics = COALESCE(tactics, summary) WHERE tactics IS NULL AND summary IS NOT NULL;
        UPDATE encounters SET difficulty_target = COALESCE(difficulty_target, metadata->>'Difficulty', metadata->>'difficulty') WHERE difficulty_target IS NULL;
        UPDATE encounters SET environment = COALESCE(environment, metadata->>'Environment', metadata->>'environment') WHERE environment IS NULL;
        UPDATE encounters SET monsters = COALESCE(NULLIF(monsters, 'null'::jsonb), metadata->'Monsters', metadata->'monsters', '[]'::jsonb) WHERE monsters = '[]'::jsonb;
        UPDATE encounters SET hooks = COALESCE(NULLIF(hooks, 'null'::jsonb), metadata->'CampaignHooks', metadata->'campaignHooks', '[]'::jsonb) WHERE hooks = '[]'::jsonb;
        UPDATE memory_events SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE continuity_records SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE combats SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE party_characters SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;
        UPDATE party_character_events SET client_owner_id = 'dndmind-demo-client' WHERE client_owner_id IS NULL;

        ALTER TABLE npcs ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE quests ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE locations ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE encounters ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE memory_events ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE continuity_records ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE combats ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE party_characters ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;
        ALTER TABLE party_character_events ALTER COLUMN client_owner_id SET DEFAULT 'dndmind-demo-client', ALTER COLUMN client_owner_id SET NOT NULL;

        ALTER TABLE npcs DROP CONSTRAINT IF EXISTS npcs_campaign_id_name_key;
        ALTER TABLE quests DROP CONSTRAINT IF EXISTS quests_campaign_id_title_key;
        ALTER TABLE locations DROP CONSTRAINT IF EXISTS locations_campaign_id_name_key;

        WITH duplicate_encounters AS (
          SELECT id,
            row_number() OVER (
              PARTITION BY campaign_id, client_owner_id, title
              ORDER BY (metadata->>'source' = 'structured_output') DESC, created_at DESC, id DESC
            ) AS row_number
          FROM encounters
        )
        DELETE FROM encounters
        WHERE id IN (SELECT id FROM duplicate_encounters WHERE row_number > 1);

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'npcs_campaign_client_owner_name_key') THEN
            ALTER TABLE npcs ADD CONSTRAINT npcs_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quests_campaign_client_owner_title_key') THEN
            ALTER TABLE quests ADD CONSTRAINT quests_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'locations_campaign_client_owner_name_key') THEN
            ALTER TABLE locations ADD CONSTRAINT locations_campaign_client_owner_name_key UNIQUE (campaign_id, client_owner_id, name);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'encounters_campaign_client_owner_title_key') THEN
            ALTER TABLE encounters ADD CONSTRAINT encounters_campaign_client_owner_title_key UNIQUE (campaign_id, client_owner_id, title);
          END IF;
        END $$;

        CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_document_id
          ON knowledge_chunks(document_id);

        CREATE INDEX IF NOT EXISTS idx_encounters_campaign_client_owner_status
          ON encounters(campaign_id, client_owner_id, status, archived_at);

        CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_cosine
          ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops)
          WITH (lists = 32)
          WHERE embedding IS NOT NULL;

        CREATE TABLE IF NOT EXISTS rules_sources (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          ruleset text NOT NULL,
          version text NOT NULL,
          title text NOT NULL,
          license_name text NULL,
          license_url text NULL,
          source_url text NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS rules_documents (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
          path text NOT NULL,
          title text NOT NULL,
          category text NULL,
          ordinal int NOT NULL DEFAULT 0,
          content_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS rules_chunks (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          document_id uuid NOT NULL REFERENCES rules_documents(id) ON DELETE CASCADE,
          chunk_index int NOT NULL,
          heading text NULL,
          content text NOT NULL,
          char_count int NULL,
          embedding vector(1536) NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS rules_entities (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
          ruleset text NOT NULL,
          version text NOT NULL,
          entity_type text NOT NULL,
          name text NOT NULL,
          slug text NOT NULL,
          summary text NOT NULL DEFAULT '',
          body text NOT NULL DEFAULT '',
          source_path text NULL,
          source_heading text NULL,
          source_chunk_id uuid NULL REFERENCES rules_chunks(id) ON DELETE SET NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS rules_monsters (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          source_id uuid NOT NULL REFERENCES rules_sources(id) ON DELETE CASCADE,
          ruleset text NOT NULL,
          version text NOT NULL,
          slug text NOT NULL,
          name text NOT NULL,
          size text NULL,
          type text NULL,
          subtype text NULL,
          alignment text NULL,
          armor_class int NULL,
          hit_points int NULL,
          hit_dice text NULL,
          speed jsonb NOT NULL DEFAULT '{}'::jsonb,
          ability_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
          saving_throws jsonb NOT NULL DEFAULT '{}'::jsonb,
          skills jsonb NOT NULL DEFAULT '{}'::jsonb,
          damage_vulnerabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
          damage_resistances jsonb NOT NULL DEFAULT '[]'::jsonb,
          damage_immunities jsonb NOT NULL DEFAULT '[]'::jsonb,
          condition_immunities jsonb NOT NULL DEFAULT '[]'::jsonb,
          senses jsonb NOT NULL DEFAULT '{}'::jsonb,
          languages text NULL,
          challenge_rating text NULL,
          xp int NULL,
          proficiency_bonus int NULL,
          traits jsonb NOT NULL DEFAULT '[]'::jsonb,
          actions jsonb NOT NULL DEFAULT '[]'::jsonb,
          reactions jsonb NOT NULL DEFAULT '[]'::jsonb,
          legendary_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
          source_path text NULL,
          source_chunk_id uuid NULL REFERENCES rules_chunks(id) ON DELETE SET NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_sources_ruleset_version_key') THEN
            ALTER TABLE rules_sources ADD CONSTRAINT rules_sources_ruleset_version_key UNIQUE (ruleset, version);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_documents_source_path_key') THEN
            ALTER TABLE rules_documents ADD CONSTRAINT rules_documents_source_path_key UNIQUE (source_id, path);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_chunks_document_chunk_key') THEN
            ALTER TABLE rules_chunks ADD CONSTRAINT rules_chunks_document_chunk_key UNIQUE (document_id, chunk_index);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_entities_ruleset_version_type_slug_key') THEN
            ALTER TABLE rules_entities ADD CONSTRAINT rules_entities_ruleset_version_type_slug_key UNIQUE (ruleset, version, entity_type, slug);
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_monsters_ruleset_version_slug_key') THEN
            ALTER TABLE rules_monsters ADD CONSTRAINT rules_monsters_ruleset_version_slug_key UNIQUE (ruleset, version, slug);
          END IF;
        END $$;

        CREATE OR REPLACE FUNCTION monster_cr_sort_key(cr text)
        RETURNS double precision AS $monster_cr_sort_key$
        DECLARE
          clean text := regexp_replace(COALESCE(cr, ''), '[^0-9/]', '', 'g');
          parts text[];
        BEGIN
          IF clean = '' THEN
            RETURN 999;
          END IF;
          IF position('/' in clean) > 0 THEN
            parts := string_to_array(clean, '/');
            IF array_length(parts, 1) = 2 AND parts[2]::double precision <> 0 THEN
              RETURN parts[1]::double precision / parts[2]::double precision;
            END IF;
            RETURN 999;
          END IF;
          RETURN clean::double precision;
        EXCEPTION WHEN others THEN
          RETURN 999;
        END;
        $monster_cr_sort_key$ LANGUAGE plpgsql IMMUTABLE;

        CREATE INDEX IF NOT EXISTS idx_rules_sources_ruleset_version ON rules_sources(ruleset, version);
        CREATE INDEX IF NOT EXISTS idx_rules_documents_source_id ON rules_documents(source_id);
        CREATE INDEX IF NOT EXISTS idx_rules_documents_category ON rules_documents(category);
        CREATE INDEX IF NOT EXISTS idx_rules_chunks_document_id ON rules_chunks(document_id);
        CREATE INDEX IF NOT EXISTS idx_rules_chunks_embedding_cosine
          ON rules_chunks USING ivfflat (embedding vector_cosine_ops)
          WITH (lists = 32)
          WHERE embedding IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_rules_entities_source_id ON rules_entities(source_id);
        CREATE INDEX IF NOT EXISTS idx_rules_entities_lookup ON rules_entities(ruleset, version, entity_type, slug);
        CREATE INDEX IF NOT EXISTS idx_rules_entities_search ON rules_entities USING gin (to_tsvector('english', name || ' ' || summary || ' ' || body));
        CREATE INDEX IF NOT EXISTS idx_rules_monsters_source_id ON rules_monsters(source_id);
        CREATE INDEX IF NOT EXISTS idx_rules_monsters_lookup ON rules_monsters(ruleset, version, slug);
        CREATE INDEX IF NOT EXISTS idx_rules_monsters_filters ON rules_monsters(ruleset, version, type, size, challenge_rating);
        CREATE INDEX IF NOT EXISTS idx_rules_monsters_search ON rules_monsters USING gin (to_tsvector('english', name || ' ' || COALESCE(type, '') || ' ' || COALESCE(subtype, '')));

        CREATE INDEX IF NOT EXISTS idx_campaigns_archived_at ON campaigns(archived_at);
        CREATE INDEX IF NOT EXISTS idx_npcs_campaign_id ON npcs(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_quests_campaign_id ON quests(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_locations_campaign_id ON locations(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_encounters_campaign_id ON encounters(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_memory_events_campaign_id ON memory_events(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_hooks_campaign_id ON hooks(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_party_characters_campaign_id ON party_characters(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_party_characters_campaign_client_owner ON party_characters(campaign_id, client_owner_id, archived_at);
        CREATE INDEX IF NOT EXISTS idx_party_character_events_campaign_id ON party_character_events(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_party_character_events_campaign_client_owner ON party_character_events(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_party_character_events_character_id ON party_character_events(character_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_campaign_client_owner ON sessions(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_npcs_campaign_client_owner ON npcs(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_quests_campaign_client_owner ON quests(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_locations_campaign_client_owner ON locations(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_encounters_campaign_client_owner ON encounters(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_combats_campaign_client_owner ON combats(campaign_id, client_owner_id, session_id, ended_at);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_combats_one_active_per_scope
          ON combats (campaign_id, client_owner_id, COALESCE(session_id, '00000000-0000-0000-0000-000000000000'::uuid))
          WHERE ended_at IS NULL;
        CREATE INDEX IF NOT EXISTS idx_combatants_combat_id ON combatants(combat_id);
        CREATE INDEX IF NOT EXISTS idx_combatants_turn_order ON combatants(combat_id, initiative DESC NULLS LAST, turn_order ASC, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_memory_events_campaign_client_owner ON memory_events(campaign_id, client_owner_id);
        CREATE INDEX IF NOT EXISTS idx_hooks_campaign_client_owner ON hooks(campaign_id, client_owner_id, status);
        CREATE INDEX IF NOT EXISTS idx_continuity_records_campaign_client_owner
          ON continuity_records(campaign_id, client_owner_id, status, type, archived_at);
        CREATE INDEX IF NOT EXISTS idx_continuity_records_related_entity
          ON continuity_records(campaign_id, client_owner_id, related_entity_type, related_entity_id);

        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'sessions_updated_at') THEN
            CREATE TRIGGER sessions_updated_at BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'party_characters_updated_at') THEN
            CREATE TRIGGER party_characters_updated_at BEFORE UPDATE ON party_characters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'npcs_updated_at') THEN
            CREATE TRIGGER npcs_updated_at BEFORE UPDATE ON npcs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'quests_updated_at') THEN
            CREATE TRIGGER quests_updated_at BEFORE UPDATE ON quests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'locations_updated_at') THEN
            CREATE TRIGGER locations_updated_at BEFORE UPDATE ON locations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'encounters_updated_at') THEN
            CREATE TRIGGER encounters_updated_at BEFORE UPDATE ON encounters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'combats_updated_at') THEN
            CREATE TRIGGER combats_updated_at BEFORE UPDATE ON combats FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'combatants_updated_at') THEN
            CREATE TRIGGER combatants_updated_at BEFORE UPDATE ON combatants FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hooks_updated_at') THEN
            CREATE TRIGGER hooks_updated_at BEFORE UPDATE ON hooks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'rules_entities_updated_at') THEN
            CREATE TRIGGER rules_entities_updated_at BEFORE UPDATE ON rules_entities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'rules_monsters_updated_at') THEN
            CREATE TRIGGER rules_monsters_updated_at BEFORE UPDATE ON rules_monsters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'continuity_records_updated_at') THEN
            CREATE TRIGGER continuity_records_updated_at BEFORE UPDATE ON continuity_records FOR EACH ROW EXECUTE FUNCTION set_updated_at();
          END IF;
        END $$;

        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, related_entity_type, related_entity_name, metadata, created_at)
        SELECT memory_events.campaign_id,
               memory_events.client_owner_id,
               memory_events.session_id,
               memory_events.title,
               memory_events.description,
               'open',
               'memory_event',
               memory_events.title,
               memory_events.metadata || jsonb_build_object('source', 'memory_event_backfill', 'memoryEventId', memory_events.id),
               memory_events.created_at
        FROM memory_events
        WHERE memory_events.event_type = 'unresolved_hook'
          AND NOT EXISTS (
            SELECT 1 FROM hooks
            WHERE hooks.campaign_id = memory_events.campaign_id
              AND hooks.client_owner_id = memory_events.client_owner_id
              AND hooks.metadata->>'memoryEventId' = memory_events.id::text
          );
        """;

    await using var cmd = db.CreateCommand(sql);
    await cmd.ExecuteNonQueryAsync();
}

static async Task EnsureDemoSeedData(NpgsqlDataSource db, Guid demoCampaignId, string demoClientOwnerId)
{
    const string sql = """
        INSERT INTO campaigns (id, name, description, system_tone)
        VALUES (
          @campaignId,
          'Shadows of Eldermire',
          'A demo campaign about a misty frontier town, a betrayed party, and old magic waking under Blackwater Mine.',
          'Cinematic, practical, and friendly to a busy Dungeon Master.'
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO sessions (id, campaign_id, client_owner_id, visibility, session_number, title, raw_notes, summary, status)
        VALUES (
          '22222222-2222-2222-2222-222222222222',
          @campaignId,
          @clientOwnerId,
          'private',
          1,
          'The Blackwater Betrayal',
          'Captain Vey betrayed the party at Blackwater Mine. He sold the old royal map to the Ashen Knives and escaped through the smuggler tunnel beneath the collapsed ore lift. Mira Thorn swore to track Vey down. Orren Vale recovered the Dawn Shard from the flooded chapel, but the relic pulsed when it came near the mine''s sealed bronze door.',
          'Captain Vey betrayed the party at Blackwater Mine, sold the royal map to the Ashen Knives, and escaped through an old smuggler tunnel. The party recovered the Dawn Shard and now needs to learn what the relic unlocks.',
          'active'
        )
        ON CONFLICT (id) DO NOTHING;

        UPDATE campaigns
        SET current_session_id = '22222222-2222-2222-2222-222222222222'
        WHERE id = @campaignId
          AND current_session_id IS NULL;

        INSERT INTO party_characters (
          campaign_id, client_owner_id, name, ancestry, class_summary, level, hp_current, hp_max,
          armor_class, passive_perception, passive_insight, passive_investigation,
          saving_throw_proficiencies, skill_proficiencies, languages, senses, speed, spellcasting,
          limited_resources, notes
        )
        SELECT @campaignId, @clientOwnerId, seed.name, seed.ancestry, seed.class_summary, seed.level, seed.hp_current, seed.hp_max,
               seed.armor_class, seed.passive_perception, seed.passive_insight, seed.passive_investigation,
               seed.saving_throw_proficiencies, seed.skill_proficiencies, seed.languages, seed.senses, seed.speed, seed.spellcasting,
               seed.limited_resources, seed.notes
        FROM (
          VALUES
            ('Mira Thorn', 'Human', 'Ranger 4', 4, 31, 34, 15, 15, 12, 11, ARRAY['Strength', 'Dexterity'], ARRAY['Perception', 'Survival', 'Stealth'], ARRAY['Common', 'Elvish'], ARRAY['normal vision'], '30 ft.', NULL, '{}'::jsonb, 'Tracks ash-marked creatures. Swore to find Captain Vey.'),
            ('Orren Vale', 'Dwarf', 'Cleric 4', 4, 35, 35, 18, 14, 14, 10, ARRAY['Wisdom', 'Charisma'], ARRAY['Insight', 'Medicine', 'Religion'], ARRAY['Common', 'Dwarvish'], ARRAY['darkvision 60 ft.'], '25 ft.', 'Prepared divine caster; healing and radiant support.', '{"channelDivinity":2}'::jsonb, 'Keeper of the Dawn Bell. The Dawn Shard reacts near old ruins.'),
            ('Nyx', 'Tiefling', 'Rogue 4', 4, 24, 28, 14, 16, 11, 15, ARRAY['Dexterity', 'Intelligence'], ARRAY['Acrobatics', 'Investigation', 'Perception', 'Sleight of Hand', 'Stealth'], ARRAY['Common', 'Infernal'], ARRAY['darkvision 60 ft.'], '30 ft.', NULL, '{}'::jsonb, 'Knows Eldermire smuggling routes and owes a debt to the Silver Lantern Inn.')
        ) AS seed(name, ancestry, class_summary, level, hp_current, hp_max, armor_class, passive_perception, passive_insight, passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages, senses, speed, spellcasting, limited_resources, notes)
        WHERE NOT EXISTS (
          SELECT 1 FROM party_characters
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND name = seed.name
        );

        INSERT INTO npcs (id, campaign_id, client_owner_id, name, role, description, disposition, last_seen_session_id, metadata)
        VALUES
          (
            '33333333-3333-3333-3333-333333333333',
            @campaignId,
            @clientOwnerId,
            'Captain Vey',
            'traitor and former guide',
            'Betrayed the party at Blackwater Mine, sold the old royal map to the Ashen Knives, and escaped through a smuggler tunnel.',
            'hostile',
            '22222222-2222-2222-2222-222222222222',
            '{"source":"demo_seed"}'::jsonb
          ),
          (
            '33333333-3333-3333-3333-333333333334',
            @campaignId,
            @clientOwnerId,
            'Mayor Elowen',
            'Eldermire patron',
            'Asked the party to protect Eldermire before the next new moon.',
            'friendly',
            '22222222-2222-2222-2222-222222222222',
            '{"source":"demo_seed"}'::jsonb
          )
        ON CONFLICT (campaign_id, client_owner_id, name) DO NOTHING;

        INSERT INTO quests (campaign_id, client_owner_id, title, status, description, last_seen_session_id, metadata)
        VALUES
          (@campaignId, @clientOwnerId, 'Hunt Captain Vey', 'open', 'Find Captain Vey and learn who paid him to sell the royal map.', '22222222-2222-2222-2222-222222222222', '{"source":"demo_seed"}'::jsonb),
          (@campaignId, @clientOwnerId, 'Unlock the Dawn Shard', 'open', 'Discover why the Dawn Shard reacts to the sealed bronze door under Blackwater Mine.', '22222222-2222-2222-2222-222222222222', '{"source":"demo_seed"}'::jsonb)
        ON CONFLICT (campaign_id, client_owner_id, title) DO NOTHING;

        INSERT INTO locations (campaign_id, client_owner_id, name, description, location_type, last_seen_session_id, metadata)
        VALUES
          (@campaignId, @clientOwnerId, 'Blackwater Mine', 'A flooded mine with a sealed bronze door, collapsed ore lift, and old smuggler tunnels.', 'dungeon', '22222222-2222-2222-2222-222222222222', '{"source":"demo_seed"}'::jsonb),
          (@campaignId, @clientOwnerId, 'Silver Lantern Inn', 'A busy Eldermire tavern where a masked agent left a black feather as a warning.', 'tavern', '22222222-2222-2222-2222-222222222222', '{"source":"demo_seed"}'::jsonb)
        ON CONFLICT (campaign_id, client_owner_id, name) DO NOTHING;

        INSERT INTO memory_events (campaign_id, client_owner_id, session_id, event_type, title, description, metadata)
        SELECT @campaignId, @clientOwnerId, '22222222-2222-2222-2222-222222222222', 'important_event', 'Captain Vey betrayed the party', 'Captain Vey sold the old royal map to the Ashen Knives and escaped through Blackwater Mine.', '{"source":"demo_seed"}'::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM memory_events
          WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId AND title = 'Captain Vey betrayed the party'
        );

        INSERT INTO memory_events (campaign_id, client_owner_id, session_id, event_type, title, description, metadata)
        SELECT @campaignId, @clientOwnerId, '22222222-2222-2222-2222-222222222222', 'unresolved_hook', 'Who paid Captain Vey?', 'The party knows Vey sold the map, but not who funded the betrayal.', '{"source":"demo_seed"}'::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM memory_events
          WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId AND title = 'Who paid Captain Vey?'
        );

        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, related_entity_type, related_entity_name, metadata)
        SELECT @campaignId, @clientOwnerId, '22222222-2222-2222-2222-222222222222', seed.title, seed.description, seed.status, seed.related_entity_type, seed.related_entity_name, '{"source":"demo_seed"}'::jsonb
        FROM (
          VALUES
            ('Who paid Captain Vey?', 'The party knows Vey sold the map, but not who funded the betrayal.', 'open', 'quest', 'Hunt Captain Vey'),
            ('What does the bronze door under Blackwater Mine unlock?', 'The Dawn Shard pulsed near the sealed bronze door, but no one knows whether it opens a vault, prison, or old shrine.', 'lead', 'location', 'Blackwater Mine'),
            ('Why did a masked agent leave a black feather at the Silver Lantern Inn?', 'Nyx recognizes the inn as a smuggling stop, and the black feather points toward Ashen Knives watchers inside Eldermire.', 'open', 'location', 'Silver Lantern Inn'),
            ('Can Mayor Elowen protect Eldermire before the next new moon?', 'Mayor Elowen asked for help before the next new moon, but the town may already have Ashen Knives informants.', 'rumor', 'npc', 'Mayor Elowen'),
            ('Track Captain Vey through the smuggler tunnel', 'Mira swore to find Vey, and the collapsed ore lift hides the route he used to escape Blackwater Mine.', 'active', 'npc', 'Captain Vey')
        ) AS seed(title, description, status, related_entity_type, related_entity_name)
        WHERE NOT EXISTS (
          SELECT 1 FROM hooks
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND title = seed.title
        );

        INSERT INTO continuity_records (campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id, related_entity_type, source_type, source_ref, confidence, tags, metadata)
        SELECT @campaignId, @clientOwnerId, seed.type, seed.title, seed.body, seed.status, seed.occurred_at_text, '22222222-2222-2222-2222-222222222222', seed.related_entity_type, 'manual', 'demo_seed', seed.confidence, seed.tags, '{"source":"demo_seed"}'::jsonb || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM (
          VALUES
            ('timeline_event', 'Captain Vey betrays the party', 'Captain Vey sold the old royal map to the Ashen Knives and escaped through the smuggler tunnel beneath Blackwater Mine.', 'canon', 'Session 1', 'npc', 1.0::numeric, ARRAY['captain vey', 'ashen knives', 'blackwater mine']),
            ('fact', 'The Dawn Shard reacts to the bronze door', 'Orren Vale recovered the Dawn Shard, and it pulsed when brought near the sealed bronze door under Blackwater Mine.', 'canon', 'Session 1', 'location', 1.0::numeric, ARRAY['dawn shard', 'blackwater mine']),
            ('hook', 'Who funded Captain Vey?', 'The party knows Vey sold the map, but not who paid for the betrayal.', 'proposed', 'After Session 1', 'quest', 0.8::numeric, ARRAY['captain vey', 'betrayal']),
            ('rumor', 'Ashen Knives watchers are inside Eldermire', 'A black feather at the Silver Lantern Inn points toward Ashen Knives observers, but no watcher has been confirmed.', 'proposed', 'After Session 1', 'faction', 0.55::numeric, ARRAY['ashen knives', 'silver lantern inn']),
            ('theory', 'The bronze door may seal an old shrine', 'One possible explanation is that the bronze door opens an old shrine, but this has not been established.', 'proposed', 'After Session 1', 'location', 0.35::numeric, ARRAY['blackwater mine', 'bronze door'])
        ) AS seed(type, title, body, status, occurred_at_text, related_entity_type, confidence, tags)
        WHERE NOT EXISTS (
          SELECT 1 FROM continuity_records
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND title = seed.title
        );
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", demoCampaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", demoClientOwnerId);
    await cmd.ExecuteNonQueryAsync();
}

static async Task EnsureDemoClientSeed(NpgsqlDataSource db, Guid campaignId, string clientOwnerId, Guid demoCampaignId, string demoClientOwnerId)
{
    if (campaignId != demoCampaignId || clientOwnerId == demoClientOwnerId)
    {
        return;
    }

    const string sql = """
        WITH demo_session AS (
          SELECT id, campaign_id, session_number, title, raw_notes, summary, status
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @demoClientOwnerId
          ORDER BY session_number ASC
          LIMIT 1
        ),
        client_session AS (
          INSERT INTO sessions (campaign_id, client_owner_id, visibility, session_number, title, raw_notes, summary, status)
          SELECT campaign_id, @clientOwnerId, 'private', session_number, title, raw_notes, summary, status
          FROM demo_session
          WHERE NOT EXISTS (
            SELECT 1 FROM sessions
            WHERE campaign_id = @campaignId
              AND client_owner_id = @clientOwnerId
          )
          RETURNING id
        ),
        target_session AS (
          SELECT id FROM client_session
          UNION ALL
          SELECT id FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY id
          LIMIT 1
        )
        INSERT INTO party_characters (
          campaign_id, client_owner_id, name, player_name, ancestry, class_summary, level, hp_current, hp_max,
          temp_hp, armor_class, initiative_modifier, passive_perception, passive_insight, passive_investigation,
          saving_throw_proficiencies, skill_proficiencies, languages, senses, speed, spellcasting, limited_resources,
          conditions, death_save_successes, death_save_failures, notes, metadata
        )
        SELECT campaign_id, @clientOwnerId, name, player_name, ancestry, class_summary, level, hp_current, hp_max,
               temp_hp, armor_class, initiative_modifier, passive_perception, passive_insight, passive_investigation,
               saving_throw_proficiencies, skill_proficiencies, languages, senses, speed, spellcasting, limited_resources,
               conditions, death_save_successes, death_save_failures, notes, metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM party_characters seed
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
          AND archived_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM party_characters existing
            WHERE existing.campaign_id = seed.campaign_id
              AND existing.client_owner_id = @clientOwnerId
              AND existing.name = seed.name
              AND existing.archived_at IS NULL
          );

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO npcs (campaign_id, client_owner_id, name, role, description, disposition, last_seen_session_id, metadata)
        SELECT campaign_id, @clientOwnerId, name, role, description, disposition, (SELECT id FROM target_session), metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM npcs
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
        ON CONFLICT (campaign_id, client_owner_id, name) DO NOTHING;

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO quests (campaign_id, client_owner_id, title, status, description, last_seen_session_id, metadata)
        SELECT campaign_id, @clientOwnerId, title, status, description, (SELECT id FROM target_session), metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM quests
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
        ON CONFLICT (campaign_id, client_owner_id, title) DO NOTHING;

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO locations (campaign_id, client_owner_id, name, description, location_type, last_seen_session_id, metadata)
        SELECT campaign_id, @clientOwnerId, name, description, location_type, (SELECT id FROM target_session), metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM locations
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
        ON CONFLICT (campaign_id, client_owner_id, name) DO NOTHING;

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO memory_events (campaign_id, client_owner_id, session_id, event_type, title, description, metadata)
        SELECT campaign_id, @clientOwnerId, (SELECT id FROM target_session), event_type, title, description, metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM memory_events seed
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
          AND NOT EXISTS (
            SELECT 1 FROM memory_events existing
            WHERE existing.campaign_id = seed.campaign_id
              AND existing.client_owner_id = @clientOwnerId
              AND existing.title = seed.title
          );

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, related_entity_type, related_entity_name, metadata)
        SELECT @campaignId, @clientOwnerId, (SELECT id FROM target_session), seed.title, seed.description, seed.status, seed.related_entity_type, seed.related_entity_name, '{"source":"demo_seed"}'::jsonb || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM (
          VALUES
            ('Who paid Captain Vey?', 'The party knows Vey sold the map, but not who funded the betrayal.', 'open', 'quest', 'Hunt Captain Vey'),
            ('What does the bronze door under Blackwater Mine unlock?', 'The Dawn Shard pulsed near the sealed bronze door, but no one knows whether it opens a vault, prison, or old shrine.', 'lead', 'location', 'Blackwater Mine'),
            ('Why did a masked agent leave a black feather at the Silver Lantern Inn?', 'Nyx recognizes the inn as a smuggling stop, and the black feather points toward Ashen Knives watchers inside Eldermire.', 'open', 'location', 'Silver Lantern Inn'),
            ('Can Mayor Elowen protect Eldermire before the next new moon?', 'Mayor Elowen asked for help before the next new moon, but the town may already have Ashen Knives informants.', 'rumor', 'npc', 'Mayor Elowen'),
            ('Track Captain Vey through the smuggler tunnel', 'Mira swore to find Vey, and the collapsed ore lift hides the route he used to escape Blackwater Mine.', 'active', 'npc', 'Captain Vey')
        ) AS seed(title, description, status, related_entity_type, related_entity_name)
        WHERE NOT EXISTS (
          SELECT 1 FROM hooks existing
          WHERE existing.campaign_id = @campaignId
            AND existing.client_owner_id = @clientOwnerId
            AND existing.title = seed.title
        );

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata)
        SELECT campaign_id, @clientOwnerId, (SELECT id FROM target_session), title, description, status, resolution, related_entity_type, related_entity_name, metadata || jsonb_build_object('clientOwnerId', @clientOwnerId)
        FROM hooks seed
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
          AND NOT EXISTS (
            SELECT 1 FROM hooks existing
            WHERE existing.campaign_id = seed.campaign_id
              AND existing.client_owner_id = @clientOwnerId
              AND existing.title = seed.title
          );

        WITH target_session AS (
          SELECT id
          FROM sessions
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          ORDER BY session_number ASC, created_at ASC
          LIMIT 1
        )
        INSERT INTO continuity_records (
          campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
          related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
          created_at, updated_at, archived_at
        )
        SELECT campaign_id, @clientOwnerId, type, title, body, status, occurred_at_text, (SELECT id FROM target_session),
               related_entity_type, related_entity_id, source_type, source_ref, confidence, tags,
               metadata || jsonb_build_object('clientOwnerId', @clientOwnerId), created_at, updated_at, archived_at
        FROM continuity_records seed
        WHERE campaign_id = @campaignId
          AND client_owner_id = @demoClientOwnerId
          AND NOT EXISTS (
            SELECT 1 FROM continuity_records existing
            WHERE existing.campaign_id = seed.campaign_id
              AND existing.client_owner_id = @clientOwnerId
              AND existing.title = seed.title
          );
        """;

    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();

    await using (var lockCmd = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtext(@lockKey));", connection, transaction))
    {
        lockCmd.Parameters.AddWithValue("lockKey", $"demo-seed:{campaignId}:{clientOwnerId}");
        await lockCmd.ExecuteNonQueryAsync();
    }

    await using var cmd = new NpgsqlCommand(sql, connection, transaction);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("demoClientOwnerId", demoClientOwnerId);
    await cmd.ExecuteNonQueryAsync();
    await transaction.CommitAsync();
}

static CampaignDto ReadCampaign(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetString(1),
    reader.IsDBNull(2) ? null : reader.GetString(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetGuid(4),
    reader.IsDBNull(5) ? null : reader.GetDateTime(5),
    reader.GetDateTime(6),
    reader.GetDateTime(7));

static PartyCharacterDto ReadPartyCharacter(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.GetString(2),
    reader.IsDBNull(3) ? null : reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    reader.GetInt32(6),
    reader.IsDBNull(7) ? null : reader.GetInt32(7),
    reader.IsDBNull(8) ? null : reader.GetInt32(8),
    reader.IsDBNull(9) ? null : reader.GetInt32(9),
    reader.IsDBNull(10) ? null : reader.GetInt32(10),
    reader.IsDBNull(11) ? null : reader.GetInt32(11),
    reader.IsDBNull(12) ? null : reader.GetInt32(12),
    reader.IsDBNull(13) ? null : reader.GetInt32(13),
    reader.IsDBNull(14) ? null : reader.GetInt32(14),
    reader.IsDBNull(15) ? [] : reader.GetFieldValue<string[]>(15),
    reader.IsDBNull(16) ? [] : reader.GetFieldValue<string[]>(16),
    reader.IsDBNull(17) ? [] : reader.GetFieldValue<string[]>(17),
    reader.IsDBNull(18) ? [] : reader.GetFieldValue<string[]>(18),
    reader.IsDBNull(19) ? null : reader.GetString(19),
    reader.IsDBNull(20) ? null : reader.GetString(20),
    JsonDocument.Parse(reader.GetString(21)).RootElement.Clone(),
    reader.IsDBNull(22) ? [] : reader.GetFieldValue<string[]>(22),
    reader.IsDBNull(23) ? null : reader.GetInt32(23),
    reader.IsDBNull(24) ? null : reader.GetInt32(24),
    reader.IsDBNull(25) ? null : reader.GetString(25),
    JsonDocument.Parse(reader.GetString(26)).RootElement.Clone(),
    reader.GetDateTime(27),
    reader.GetDateTime(28));

static PartyCharacterEventDto ReadPartyCharacterEvent(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.GetGuid(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    reader.IsDBNull(6) ? null : JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.IsDBNull(7) ? null : JsonDocument.Parse(reader.GetString(7)).RootElement.Clone(),
    reader.IsDBNull(8) ? null : reader.GetGuid(8),
    reader.GetDateTime(9));

static SessionDto ReadSession(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.GetInt32(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    reader.GetString(6),
    reader.GetDateTime(7),
    reader.GetDateTime(8));

static DocumentDto ReadDocument(NpgsqlDataReader reader, bool includeContent) => new(
    reader.GetGuid(0),
    reader.IsDBNull(1) ? null : reader.GetGuid(1),
    reader.GetString(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    includeContent ? reader.GetString(5) : null,
    JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.GetDateTime(7),
    reader.GetInt32(8));

static async Task<CampaignDto?> LoadCampaign(Guid campaignId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, name, description, system_tone, current_session_id, archived_at, created_at, updated_at
        FROM campaigns
        WHERE id = @id
          AND archived_at IS NULL
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("id", campaignId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadCampaign(reader) : null;
}

static async Task<List<PartyCharacterDto>> LoadParty(Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
               hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
               passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
               senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
               death_save_failures, notes, metadata, created_at, updated_at
        FROM party_characters
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        ORDER BY created_at ASC
        """;
    var party = new List<PartyCharacterDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        party.Add(ReadPartyCharacter(reader));
    }

    return party;
}

static async Task<List<RulesEntityDto>> LoadRulesEntities(
    NpgsqlDataSource db,
    string? ruleset,
    string? version,
    string? entityType,
    string? query,
    string? slug,
    int limit)
{
    var resolvedRuleset = string.IsNullOrWhiteSpace(ruleset) ? "dnd5e" : ruleset.Trim();
    var resolvedVersion = string.IsNullOrWhiteSpace(version) || string.Equals(version.Trim(), "latest", StringComparison.OrdinalIgnoreCase)
        ? null
        : version.Trim();
    var types = NormalizeRuleEntityTypes(entityType);
    var sql = new StringBuilder("""
        WITH selected_source AS (
          SELECT id, ruleset, version, license_name, license_url, source_url
          FROM rules_sources
          WHERE ruleset = @ruleset
            AND (@version IS NULL OR version = @version)
          ORDER BY created_at DESC, version DESC
          LIMIT 1
        )
        SELECT re.id, re.source_id, re.ruleset, re.version, re.entity_type, re.name, re.slug,
               re.summary, re.body, re.source_path, re.source_heading, re.source_chunk_id, re.metadata,
               rd.id AS document_id, ss.license_name, ss.license_url, ss.source_url, re.created_at, re.updated_at
        FROM rules_entities re
        JOIN selected_source ss ON ss.id = re.source_id
        LEFT JOIN rules_chunks rc ON rc.id = re.source_chunk_id
        LEFT JOIN rules_documents rd ON rd.id = rc.document_id
        WHERE 1 = 1
        """);

    if (types.Length > 0)
    {
        sql.AppendLine("          AND re.entity_type = ANY(@entityTypes)");
    }
    if (!string.IsNullOrWhiteSpace(slug))
    {
        sql.AppendLine("          AND re.slug = @slug");
    }
    if (!string.IsNullOrWhiteSpace(query))
    {
        sql.AppendLine("""
          AND (
            re.name ILIKE ('%' || @query || '%')
            OR re.slug ILIKE ('%' || @query || '%')
            OR re.summary ILIKE ('%' || @query || '%')
            OR re.body ILIKE ('%' || @query || '%')
          )
        """);
    }
    sql.AppendLine("""
        ORDER BY
          CASE re.entity_type WHEN 'action' THEN 0 WHEN 'bonus_action' THEN 1 WHEN 'reaction' THEN 2 WHEN 'condition' THEN 3 ELSE 4 END,
          re.name ASC
        LIMIT @limit
        """);

    var entities = new List<RulesEntityDto>();
    await using var cmd = db.CreateCommand(sql.ToString());
    cmd.Parameters.AddWithValue("ruleset", resolvedRuleset);
    cmd.Parameters.Add(new NpgsqlParameter("version", NpgsqlDbType.Text) { Value = (object?)resolvedVersion ?? DBNull.Value });
    cmd.Parameters.AddWithValue("limit", Math.Clamp(limit, 1, 200));
    if (types.Length > 0)
    {
        cmd.Parameters.Add(new NpgsqlParameter("entityTypes", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = types });
    }
    if (!string.IsNullOrWhiteSpace(slug))
    {
        cmd.Parameters.AddWithValue("slug", slug.Trim().ToLowerInvariant());
    }
    if (!string.IsNullOrWhiteSpace(query))
    {
        cmd.Parameters.AddWithValue("query", query.Trim());
    }

    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        var metadata = JsonDocument.Parse(reader.GetString(12)).RootElement.Clone();
        var citation = new RulesEntityCitationDto(
            "rules",
            reader.GetString(5),
            reader.IsDBNull(10) ? null : reader.GetString(10),
            reader.IsDBNull(11) ? null : reader.GetGuid(11).ToString(),
            reader.IsDBNull(13) ? null : reader.GetGuid(13).ToString(),
            reader.GetString(2),
            reader.GetString(3),
            metadata.TryGetProperty("category", out var category) && category.ValueKind == JsonValueKind.String ? category.GetString() : null,
            reader.IsDBNull(9) ? null : reader.GetString(9),
            reader.IsDBNull(14) ? null : reader.GetString(14),
            reader.IsDBNull(15) ? null : reader.GetString(15),
            reader.IsDBNull(16) ? null : reader.GetString(16),
            reader.GetString(7),
            "rules_entity");
        entities.Add(new RulesEntityDto(
            reader.GetGuid(0),
            reader.GetGuid(1),
            reader.GetString(2),
            reader.GetString(3),
            reader.GetString(4),
            reader.GetString(5),
            reader.GetString(6),
            reader.GetString(7),
            reader.GetString(8),
            reader.IsDBNull(9) ? null : reader.GetString(9),
            reader.IsDBNull(10) ? null : reader.GetString(10),
            reader.IsDBNull(11) ? null : reader.GetGuid(11),
            metadata,
            citation,
            reader.GetDateTime(17),
            reader.GetDateTime(18)));
    }
    return entities;
}

static string[] NormalizeRuleEntityTypes(string? entityType)
{
    if (string.IsNullOrWhiteSpace(entityType))
    {
        return [];
    }
    return entityType
        .Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
        .Select(NormalizeToken)
        .Where(value => value is "action" or "bonus_action" or "reaction" or "condition" or "rule_concept")
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToArray();
}

static async Task<List<RulesMonsterDto>> LoadRulesMonsters(
    NpgsqlDataSource db,
    MonsterSearchQuery query,
    string? slug,
    int limit)
{
    var resolvedRuleset = string.IsNullOrWhiteSpace(query.Ruleset) ? "dnd5e" : query.Ruleset.Trim();
    var resolvedVersion = string.IsNullOrWhiteSpace(query.Version) || string.Equals(query.Version.Trim(), "latest", StringComparison.OrdinalIgnoreCase)
        ? null
        : query.Version.Trim();
    var sql = new StringBuilder("""
        WITH selected_source AS (
          SELECT id, ruleset, version, license_name, license_url, source_url
          FROM rules_sources
          WHERE ruleset = @ruleset
            AND (@version IS NULL OR version = @version)
          ORDER BY created_at DESC, version DESC
          LIMIT 1
        )
        SELECT rm.id, rm.source_id, rm.ruleset, rm.version, rm.slug, rm.name, rm.size, rm.type, rm.subtype,
               rm.alignment, rm.armor_class, rm.hit_points, rm.hit_dice, rm.speed, rm.ability_scores,
               rm.saving_throws, rm.skills, rm.damage_vulnerabilities, rm.damage_resistances,
               rm.damage_immunities, rm.condition_immunities, rm.senses, rm.languages,
               rm.challenge_rating, rm.xp, rm.proficiency_bonus, rm.traits, rm.actions,
               rm.reactions, rm.legendary_actions, rm.source_path, rm.source_chunk_id, rm.metadata,
               rd.id AS document_id, ss.license_name, ss.license_url, ss.source_url, rm.created_at, rm.updated_at
        FROM rules_monsters rm
        JOIN selected_source ss ON ss.id = rm.source_id
        LEFT JOIN rules_chunks rc ON rc.id = rm.source_chunk_id
        LEFT JOIN rules_documents rd ON rd.id = rc.document_id
        WHERE 1 = 1
        """);
    if (!string.IsNullOrWhiteSpace(slug))
    {
        sql.AppendLine("          AND rm.slug = @slug");
    }
    if (!string.IsNullOrWhiteSpace(query.Q))
    {
        sql.AppendLine("""
          AND (
            rm.name ILIKE ('%' || @query || '%')
            OR rm.slug ILIKE ('%' || @query || '%')
            OR rm.type ILIKE ('%' || @query || '%')
            OR rm.subtype ILIKE ('%' || @query || '%')
          )
        """);
    }
    if (!string.IsNullOrWhiteSpace(query.Type))
    {
        sql.AppendLine("          AND lower(rm.type) = lower(@type)");
    }
    if (!string.IsNullOrWhiteSpace(query.Size))
    {
        sql.AppendLine("          AND lower(rm.size) = lower(@size)");
    }
    if (!string.IsNullOrWhiteSpace(query.ChallengeRatingMin))
    {
        sql.AppendLine("          AND monster_cr_sort_key(rm.challenge_rating) >= monster_cr_sort_key(@crMin)");
    }
    if (!string.IsNullOrWhiteSpace(query.ChallengeRatingMax))
    {
        sql.AppendLine("          AND monster_cr_sort_key(rm.challenge_rating) <= monster_cr_sort_key(@crMax)");
    }
    sql.AppendLine();
    sql.AppendLine("""
        ORDER BY monster_cr_sort_key(rm.challenge_rating), rm.name
        LIMIT @limit
        """);

    var monsters = new List<RulesMonsterDto>();
    await using var cmd = db.CreateCommand(sql.ToString());
    cmd.Parameters.AddWithValue("ruleset", resolvedRuleset);
    cmd.Parameters.Add(new NpgsqlParameter("version", NpgsqlDbType.Text) { Value = (object?)resolvedVersion ?? DBNull.Value });
    cmd.Parameters.AddWithValue("limit", Math.Clamp(limit, 1, 200));
    if (!string.IsNullOrWhiteSpace(slug))
    {
        cmd.Parameters.AddWithValue("slug", SlugFromName(slug));
    }
    if (!string.IsNullOrWhiteSpace(query.Q))
    {
        cmd.Parameters.AddWithValue("query", query.Q.Trim());
    }
    if (!string.IsNullOrWhiteSpace(query.Type))
    {
        cmd.Parameters.AddWithValue("type", query.Type.Trim());
    }
    if (!string.IsNullOrWhiteSpace(query.Size))
    {
        cmd.Parameters.AddWithValue("size", query.Size.Trim());
    }
    if (!string.IsNullOrWhiteSpace(query.ChallengeRatingMin))
    {
        cmd.Parameters.AddWithValue("crMin", query.ChallengeRatingMin.Trim());
    }
    if (!string.IsNullOrWhiteSpace(query.ChallengeRatingMax))
    {
        cmd.Parameters.AddWithValue("crMax", query.ChallengeRatingMax.Trim());
    }

    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        monsters.Add(ReadRulesMonster(reader));
    }
    return monsters;
}

static async Task<RulesMonsterDto?> LoadRulesMonster(NpgsqlDataSource db, string? slug, string? ruleset, string? version)
{
    if (string.IsNullOrWhiteSpace(slug))
    {
        return null;
    }
    var monsters = await LoadRulesMonsters(db, new MonsterSearchQuery(null, null, null, null, null, ruleset, version), slug, 1);
    return monsters.Count == 0 ? null : monsters[0];
}

static RulesMonsterDto ReadRulesMonster(NpgsqlDataReader reader)
{
    var metadata = JsonDocument.Parse(reader.GetString(32)).RootElement.Clone();
    var citation = new RulesMonsterCitationDto(
        "rules",
        reader.GetString(5),
        MetadataText(metadata, "sourceHeading"),
        reader.IsDBNull(31) ? null : reader.GetGuid(31).ToString(),
        reader.IsDBNull(33) ? null : reader.GetGuid(33).ToString(),
        reader.GetString(2),
        reader.GetString(3),
        MetadataText(metadata, "category"),
        reader.IsDBNull(30) ? null : reader.GetString(30),
        reader.IsDBNull(34) ? null : reader.GetString(34),
        reader.IsDBNull(35) ? null : reader.GetString(35),
        reader.IsDBNull(36) ? null : reader.GetString(36),
        MonsterCitationSnippet(reader));
    return new RulesMonsterDto(
        reader.GetGuid(0),
        reader.GetGuid(1),
        reader.GetString(2),
        reader.GetString(3),
        reader.GetString(4),
        reader.GetString(5),
        reader.IsDBNull(6) ? null : reader.GetString(6),
        reader.IsDBNull(7) ? null : reader.GetString(7),
        reader.IsDBNull(8) ? null : reader.GetString(8),
        reader.IsDBNull(9) ? null : reader.GetString(9),
        reader.IsDBNull(10) ? null : reader.GetInt32(10),
        reader.IsDBNull(11) ? null : reader.GetInt32(11),
        reader.IsDBNull(12) ? null : reader.GetString(12),
        JsonDocument.Parse(reader.GetString(13)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(14)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(15)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(16)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(17)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(18)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(19)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(20)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(21)).RootElement.Clone(),
        reader.IsDBNull(22) ? null : reader.GetString(22),
        reader.IsDBNull(23) ? null : reader.GetString(23),
        reader.IsDBNull(24) ? null : reader.GetInt32(24),
        reader.IsDBNull(25) ? null : reader.GetInt32(25),
        JsonDocument.Parse(reader.GetString(26)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(27)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(28)).RootElement.Clone(),
        JsonDocument.Parse(reader.GetString(29)).RootElement.Clone(),
        reader.IsDBNull(30) ? null : reader.GetString(30),
        reader.IsDBNull(31) ? null : reader.GetGuid(31),
        metadata,
        citation,
        reader.GetDateTime(37),
        reader.GetDateTime(38));
}

static string MonsterCitationSnippet(NpgsqlDataReader reader)
{
    var parts = new[]
    {
        reader.GetString(5),
        reader.IsDBNull(10) ? null : $"AC {reader.GetInt32(10)}",
        reader.IsDBNull(11) ? null : $"HP {reader.GetInt32(11)}",
        reader.IsDBNull(23) ? null : $"CR {reader.GetString(23)}",
        reader.IsDBNull(24) ? null : $"{reader.GetInt32(24)} XP"
    }.Where(part => !string.IsNullOrWhiteSpace(part));
    return string.Join(" | ", parts);
}

static async Task<CombatDto?> LoadActiveCombat(Guid campaignId, Guid? sessionId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id
        FROM combats
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND ended_at IS NULL
          AND COALESCE(session_id, '00000000-0000-0000-0000-000000000000'::uuid) =
              COALESCE(@sessionId, '00000000-0000-0000-0000-000000000000'::uuid)
        ORDER BY started_at DESC
        LIMIT 1
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.Add(new NpgsqlParameter("sessionId", NpgsqlDbType.Uuid) { Value = (object?)sessionId ?? DBNull.Value });
    var combatId = await cmd.ExecuteScalarAsync();
    return combatId is Guid id ? await LoadCombat(id, clientOwnerId, db) : null;
}

static async Task<CombatDto?> LoadCombatByCombatant(Guid combatantId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT combats.id
        FROM combatants
        JOIN combats ON combats.id = combatants.combat_id
        WHERE combatants.id = @combatantId
          AND combats.client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatantId", combatantId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var combatId = await cmd.ExecuteScalarAsync();
    return combatId is Guid id ? await LoadCombat(id, clientOwnerId, db) : null;
}

static async Task<CombatDto?> LoadCombat(Guid combatId, string clientOwnerId, NpgsqlDataSource db)
{
    const string combatSql = """
        SELECT id, campaign_id, session_id, name, round_number, current_turn_index, metadata, started_at, ended_at, updated_at
        FROM combats
        WHERE id = @combatId
          AND client_owner_id = @clientOwnerId
        """;

    Guid id;
    Guid campaignId;
    Guid? sessionId;
    string name;
    int roundNumber;
    int currentTurnIndex;
    JsonElement metadata;
    DateTime startedAt;
    DateTime? endedAt;
    DateTime updatedAt;

    await using (var cmd = db.CreateCommand(combatSql))
    {
        cmd.Parameters.AddWithValue("combatId", combatId);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync())
        {
            return null;
        }

        id = reader.GetGuid(0);
        campaignId = reader.GetGuid(1);
        sessionId = reader.IsDBNull(2) ? null : reader.GetGuid(2);
        name = reader.GetString(3);
        roundNumber = reader.GetInt32(4);
        currentTurnIndex = reader.GetInt32(5);
        metadata = JsonDocument.Parse(reader.GetString(6)).RootElement.Clone();
        startedAt = reader.GetDateTime(7);
        endedAt = reader.IsDBNull(8) ? null : reader.GetDateTime(8);
        updatedAt = reader.GetDateTime(9);
    }

    var combatants = await LoadCombatants(combatId, db);
    var boundedTurnIndex = combatants.Count == 0 ? 0 : Math.Min(currentTurnIndex, combatants.Count - 1);
    Guid? currentCombatantId = combatants.Count == 0 ? null : combatants[boundedTurnIndex].Id;

    return new CombatDto(
        id,
        campaignId,
        sessionId,
        name,
        roundNumber,
        boundedTurnIndex,
        currentCombatantId,
        metadata,
        startedAt,
        endedAt,
        updatedAt,
        combatants);
}

static async Task<List<CombatantDto>> LoadCombatants(Guid combatId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, combat_id, combatant_type, name, initiative, turn_order, hp_current, hp_max, temp_hp,
               armor_class, conditions, concentrating, concentration_effect, concentration_status, concentration_ended_at,
               death_save_successes, death_save_failures, death_save_state, notes, source_type, source_id, source_metadata, created_at, updated_at
        FROM combatants
        WHERE combat_id = @combatId
        ORDER BY initiative DESC NULLS LAST, turn_order ASC, created_at ASC
        """;

    var combatants = new List<CombatantDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatId", combatId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        combatants.Add(ReadCombatant(reader));
    }
    return combatants;
}

static CombatantDto ReadCombatant(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.GetString(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetInt32(4),
    reader.GetInt32(5),
    reader.IsDBNull(6) ? null : reader.GetInt32(6),
    reader.IsDBNull(7) ? null : reader.GetInt32(7),
    reader.IsDBNull(8) ? null : reader.GetInt32(8),
    reader.IsDBNull(9) ? null : reader.GetInt32(9),
    ReadCombatConditions(reader.GetString(10)),
    reader.GetBoolean(11),
    reader.IsDBNull(12) ? null : reader.GetString(12),
    reader.GetString(13),
    reader.IsDBNull(14) ? null : reader.GetDateTime(14),
    reader.IsDBNull(15) ? null : reader.GetInt32(15),
    reader.IsDBNull(16) ? null : reader.GetInt32(16),
    reader.IsDBNull(17) ? null : reader.GetString(17),
    reader.IsDBNull(18) ? null : reader.GetString(18),
    reader.IsDBNull(19) ? null : reader.GetString(19),
    reader.IsDBNull(20) ? null : reader.GetGuid(20),
    JsonDocument.Parse(reader.GetString(21)).RootElement.Clone(),
    reader.GetDateTime(22),
    reader.GetDateTime(23));

static IReadOnlyList<CombatConditionDto> ReadCombatConditions(string json)
{
    try
    {
        using var document = JsonDocument.Parse(json);
        if (document.RootElement.ValueKind != JsonValueKind.Array)
        {
            return [];
        }
        return NormalizeCombatConditions(document.RootElement);
    }
    catch (JsonException)
    {
        return [];
    }
}

static string EncounterTitle(SaveEncounterRequest request) =>
    CompactText(string.IsNullOrWhiteSpace(request.Name) ? request.Title : request.Name, 180);

static string? NormalizeEncounterStatus(string? value)
{
    var normalized = string.IsNullOrWhiteSpace(value) ? null : value.Trim().ToLowerInvariant();
    return normalized is "planned" or "active" or "completed" ? normalized : null;
}

static string EncounterMonsterJson(SaveEncounterRequest request) =>
    JsonArrayFromElements(request.Monsters);

static string EncounterHooksJson(SaveEncounterRequest request)
{
    var hooks = (request.Hooks is { Length: > 0 } ? request.Hooks : request.CampaignHooks) ?? [];
    return JsonSerializer.Serialize(NormalizeStringArray(hooks));
}

static string JsonArrayFromElements(JsonElement[]? values)
{
    if (values is null || values.Length == 0)
    {
        return "[]";
    }
    return JsonSerializer.Serialize(values.Take(50).Select(value => value.Clone()).ToArray());
}

static void AddEncounterPlanParameters(
    NpgsqlCommand cmd,
    SaveEncounterRequest request,
    string status,
    string monstersJson,
    string hazardsJson,
    string hooksJson,
    Dictionary<string, object?> difficultyEstimate,
    Dictionary<string, object?> metadata)
{
    var tactics = CompactText(request.Tactics, 4000);
    cmd.Parameters.AddWithValue("description", BlankToDbNull(request.Description));
    cmd.Parameters.AddWithValue("environment", BlankToDbNull(request.Environment));
    cmd.Parameters.AddWithValue("objective", BlankToDbNull(request.Objective));
    cmd.Parameters.AddWithValue("difficultyTarget", BlankToDbNull(request.DifficultyTarget ?? request.Difficulty));
    cmd.Parameters.AddWithValue("status", status);
    cmd.Parameters.AddWithValue("summary", BlankToDbNull(request.Description ?? tactics));
    cmd.Parameters.AddWithValue("notes", BlankToDbNull(request.Notes));
    cmd.Parameters.Add(new NpgsqlParameter("monsters", NpgsqlDbType.Jsonb) { Value = monstersJson });
    cmd.Parameters.Add(new NpgsqlParameter("hazards", NpgsqlDbType.Jsonb) { Value = hazardsJson });
    cmd.Parameters.AddWithValue("treasureNotes", BlankToDbNull(request.TreasureNotes ?? CompactList(request.Rewards)));
    cmd.Parameters.AddWithValue("tactics", BlankToDbNull(tactics));
    cmd.Parameters.Add(new NpgsqlParameter("hooks", NpgsqlDbType.Jsonb) { Value = hooksJson });
    cmd.Parameters.Add(new NpgsqlParameter("difficultyEstimate", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(difficultyEstimate)
    });
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(metadata)
    });
}

static Dictionary<string, object?> BuildEncounterMetadata(
    string clientOwnerId,
    SaveEncounterRequest request,
    Dictionary<string, object?> difficultyEstimate)
{
    var metadata = BuildStructuredMetadata(
        clientOwnerId,
        new Dictionary<string, object?>
        {
            ["Difficulty"] = request.DifficultyTarget ?? request.Difficulty,
            ["Environment"] = request.Environment,
            ["Objective"] = request.Objective,
            ["Monsters"] = request.Monsters,
            ["Hazards"] = request.Hazards,
            ["ScalingOptions"] = request.ScalingOptions,
            ["Rewards"] = request.Rewards,
            ["CampaignHooks"] = request.CampaignHooks ?? request.Hooks,
            ["Tactics"] = request.Tactics,
            ["TreasureNotes"] = request.TreasureNotes,
            ["DifficultyEstimate"] = difficultyEstimate
        },
        request.Image,
        "encounter");

    if (request.Metadata.HasValue && request.Metadata.Value.ValueKind == JsonValueKind.Object)
    {
        foreach (var property in request.Metadata.Value.EnumerateObject())
        {
            if (!metadata.ContainsKey(property.Name))
            {
                metadata[property.Name] = property.Value.Clone();
            }
        }
    }

    return metadata;
}

static Dictionary<string, object?> BuildEncounterDifficultyEstimate(IReadOnlyList<PartyCharacterDto> party, JsonElement[]? monsters)
{
    var warnings = new List<string>();
    var thresholds = new Dictionary<string, int> { ["Easy"] = 0, ["Medium"] = 0, ["Hard"] = 0, ["Deadly"] = 0 };
    if (party.Count == 0)
    {
        warnings.Add("No party members are saved, so party thresholds cannot be calculated.");
    }

    foreach (var member in party)
    {
        var levelThresholds = EncounterThresholdsForLevel(member.Level);
        foreach (var key in thresholds.Keys.ToArray())
        {
            thresholds[key] += levelThresholds[key];
        }
    }

    var monsterCount = 0;
    var totalMonsterXp = 0;
    if (monsters is null || monsters.Length == 0)
    {
        warnings.Add("No monsters are listed yet, so monster XP cannot be calculated.");
    }
    else
    {
        foreach (var monster in monsters)
        {
            var count = Math.Clamp(JsonInt(monster, ["count", "quantity"], 1) ?? 1, 1, 50);
            monsterCount += count;
            var xp = JsonInt(monster, ["xp", "experience"], null) ?? XpFromCr(JsonText(monster, ["cr", "challengeRating", "challenge"]));
            var name = JsonText(monster, ["name", "title", "creature"]) ?? "monster";
            xp ??= KnownMonsterXp(name);
            if (xp is int knownXp && knownXp > 0)
            {
                totalMonsterXp += count * knownXp;
            }
            else
            {
                warnings.Add($"{name} is missing SRD XP/CR data.");
            }
        }
    }

    var multiplier = MonsterMultiplier(monsterCount);
    var adjustedXp = (int)Math.Round(totalMonsterXp * multiplier, MidpointRounding.AwayFromZero);
    var difficulty = "Unknown";
    if (party.Count > 0 && totalMonsterXp > 0)
    {
        difficulty = "Trivial";
        foreach (var label in new[] { "Easy", "Medium", "Hard", "Deadly" })
        {
            if (adjustedXp >= thresholds[label])
            {
                difficulty = label;
            }
        }
    }

    return new Dictionary<string, object?>
    {
        ["totalMonsterXp"] = totalMonsterXp,
        ["monsterCount"] = monsterCount,
        ["multiplier"] = multiplier,
        ["adjustedXp"] = adjustedXp,
        ["partyThresholds"] = thresholds,
        ["difficulty"] = difficulty,
        ["warnings"] = warnings,
        ["isComplete"] = warnings.Count == 0,
        ["explanation"] = party.Count > 0 && totalMonsterXp > 0
            ? $"{monsterCount} monster(s) worth {totalMonsterXp} XP use a x{multiplier:g} multiplier, for {adjustedXp} adjusted XP."
            : "Encounter difficulty is partial until saved party levels and monster XP/CR data are available."
    };
}

static Dictionary<string, int> EncounterThresholdsForLevel(int level)
{
    var normalized = Math.Clamp(level, 1, 20);
    return normalized switch
    {
        1 => new() { ["Easy"] = 25, ["Medium"] = 50, ["Hard"] = 75, ["Deadly"] = 100 },
        2 => new() { ["Easy"] = 50, ["Medium"] = 100, ["Hard"] = 150, ["Deadly"] = 200 },
        3 => new() { ["Easy"] = 75, ["Medium"] = 150, ["Hard"] = 225, ["Deadly"] = 400 },
        4 => new() { ["Easy"] = 125, ["Medium"] = 250, ["Hard"] = 375, ["Deadly"] = 500 },
        5 => new() { ["Easy"] = 250, ["Medium"] = 500, ["Hard"] = 750, ["Deadly"] = 1100 },
        6 => new() { ["Easy"] = 300, ["Medium"] = 600, ["Hard"] = 900, ["Deadly"] = 1400 },
        7 => new() { ["Easy"] = 350, ["Medium"] = 750, ["Hard"] = 1100, ["Deadly"] = 1700 },
        8 => new() { ["Easy"] = 450, ["Medium"] = 900, ["Hard"] = 1400, ["Deadly"] = 2100 },
        9 => new() { ["Easy"] = 550, ["Medium"] = 1100, ["Hard"] = 1600, ["Deadly"] = 2400 },
        10 => new() { ["Easy"] = 600, ["Medium"] = 1200, ["Hard"] = 1900, ["Deadly"] = 2800 },
        11 => new() { ["Easy"] = 800, ["Medium"] = 1600, ["Hard"] = 2400, ["Deadly"] = 3600 },
        12 => new() { ["Easy"] = 1000, ["Medium"] = 2000, ["Hard"] = 3000, ["Deadly"] = 4500 },
        13 => new() { ["Easy"] = 1100, ["Medium"] = 2200, ["Hard"] = 3400, ["Deadly"] = 5100 },
        14 => new() { ["Easy"] = 1250, ["Medium"] = 2500, ["Hard"] = 3800, ["Deadly"] = 5700 },
        15 => new() { ["Easy"] = 1400, ["Medium"] = 2800, ["Hard"] = 4300, ["Deadly"] = 6400 },
        16 => new() { ["Easy"] = 1600, ["Medium"] = 3200, ["Hard"] = 4800, ["Deadly"] = 7200 },
        17 => new() { ["Easy"] = 2000, ["Medium"] = 3900, ["Hard"] = 5900, ["Deadly"] = 8800 },
        18 => new() { ["Easy"] = 2100, ["Medium"] = 4200, ["Hard"] = 6300, ["Deadly"] = 9500 },
        19 => new() { ["Easy"] = 2400, ["Medium"] = 4900, ["Hard"] = 7300, ["Deadly"] = 10900 },
        _ => new() { ["Easy"] = 2800, ["Medium"] = 5700, ["Hard"] = 8500, ["Deadly"] = 12700 }
    };
}

static double MonsterMultiplier(int monsterCount) =>
    monsterCount <= 1 ? 1 :
    monsterCount == 2 ? 1.5 :
    monsterCount <= 6 ? 2 :
    monsterCount <= 10 ? 2.5 :
    monsterCount <= 14 ? 3 : 4;

static int? XpFromCr(string? cr)
{
    if (string.IsNullOrWhiteSpace(cr))
    {
        return null;
    }
    return cr.Trim().ToUpperInvariant() switch
    {
        "0" => 10,
        "1/8" => 25,
        "1/4" => 50,
        "1/2" => 100,
        "1" => 200,
        "2" => 450,
        "3" => 700,
        "4" => 1100,
        "5" => 1800,
        "6" => 2300,
        "7" => 2900,
        "8" => 3900,
        "9" => 5000,
        "10" => 5900,
        "11" => 7200,
        "12" => 8400,
        "13" => 10000,
        "14" => 11500,
        "15" => 13000,
        "16" => 15000,
        "17" => 18000,
        "18" => 20000,
        "19" => 22000,
        "20" => 25000,
        "21" => 33000,
        "22" => 41000,
        "23" => 50000,
        "24" => 62000,
        "25" => 75000,
        "26" => 90000,
        "27" => 105000,
        "28" => 120000,
        "29" => 135000,
        "30" => 155000,
        _ => null
    };
}

static int? KnownMonsterXp(string name)
{
    var lower = name.ToLowerInvariant();
    var known = new (string Name, int Xp)[]
    {
        ("Cult Fanatic", 450),
        ("Bandit Captain", 450),
        ("Ogre", 450),
        ("Bugbear", 200),
        ("Hobgoblin", 100),
        ("Gnoll", 100),
        ("Orc", 100),
        ("Thug", 100),
        ("Scout", 100),
        ("Goblin", 50),
        ("Skeleton", 50),
        ("Zombie", 50),
        ("Wolf", 50),
        ("Kobold", 25),
        ("Cultist", 25),
        ("Bandit", 25),
        ("Guard", 25),
        ("Dragon", 1800)
    };
    foreach (var (monsterName, xp) in known)
    {
        if (Regex.IsMatch(lower, $@"\b{Regex.Escape(monsterName.ToLowerInvariant())}s?\b"))
        {
            return xp;
        }
    }
    return null;
}

static int? JsonInt(JsonElement element, string[] names, int? fallback)
{
    if (element.ValueKind != JsonValueKind.Object)
    {
        return fallback;
    }
    foreach (var name in names)
    {
        if (!element.TryGetProperty(name, out var property))
        {
            continue;
        }
        if (property.ValueKind == JsonValueKind.Number && property.TryGetInt32(out var value))
        {
            return value;
        }
        if (property.ValueKind == JsonValueKind.String && int.TryParse(property.GetString(), out var parsed))
        {
            return parsed;
        }
    }
    return fallback;
}

static Guid? JsonGuid(JsonElement element, string[] names)
{
    if (element.ValueKind != JsonValueKind.Object)
    {
        return null;
    }
    foreach (var name in names)
    {
        if (element.TryGetProperty(name, out var property))
        {
            var value = property.ValueKind == JsonValueKind.String ? property.GetString() : property.ToString();
            return Guid.TryParse(value, out var parsed) ? parsed : null;
        }
    }
    return null;
}

static string? JsonText(JsonElement element, string[] names)
{
    if (element.ValueKind != JsonValueKind.Object)
    {
        return element.ValueKind == JsonValueKind.String ? element.GetString() : null;
    }
    foreach (var name in names)
    {
        if (element.TryGetProperty(name, out var property))
        {
            return property.ValueKind == JsonValueKind.String ? property.GetString() : property.ToString();
        }
    }
    return null;
}

static string? MetadataText(JsonElement metadata, string key)
{
    if (metadata.ValueKind != JsonValueKind.Object || !metadata.TryGetProperty(key, out var value))
    {
        return null;
    }
    return value.ValueKind == JsonValueKind.String ? value.GetString() : value.ToString();
}

static void AddCombatantParameters(NpgsqlCommand cmd, CombatantWriteRequest request)
{
    var combatantType = NormalizeCombatantType(request.CombatantType);
    cmd.Parameters.AddWithValue("combatantType", combatantType);
    cmd.Parameters.AddWithValue("name", request.Name.Trim());
    cmd.Parameters.AddWithValue("initiative", (object?)request.Initiative ?? DBNull.Value);
    cmd.Parameters.AddWithValue("hpCurrent", (object?)request.HpCurrent ?? DBNull.Value);
    cmd.Parameters.AddWithValue("hpMax", (object?)request.HpMax ?? DBNull.Value);
    cmd.Parameters.AddWithValue("tempHp", (object?)request.TempHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("armorClass", (object?)request.ArmorClass ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("conditions", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(request.Conditions is JsonElement conditions ? NormalizeCombatConditions(conditions) : [])
    });
    var concentrating = request.Concentrating ?? false;
    var concentrationStatus = NormalizeConcentrationStatus(request.ConcentrationStatus, concentrating);
    cmd.Parameters.AddWithValue("concentrating", concentrating);
    cmd.Parameters.AddWithValue("concentrationEffect", BlankToDbNull(request.ConcentrationEffect));
    cmd.Parameters.AddWithValue("concentrationStatus", concentrationStatus);
    cmd.Parameters.Add(new NpgsqlParameter("concentrationEndedAt", NpgsqlDbType.TimestampTz)
    {
        Value = concentrationStatus is "ended" or "broken" ? DateTimeOffset.UtcNow : DBNull.Value
    });
    cmd.Parameters.AddWithValue("deathSaveSuccesses", (object?)ClampDeathSaveCount(request.DeathSaveSuccesses) ?? DBNull.Value);
    cmd.Parameters.AddWithValue("deathSaveFailures", (object?)ClampDeathSaveCount(request.DeathSaveFailures) ?? DBNull.Value);
    cmd.Parameters.AddWithValue("deathSaveState", BlankToDbNull(NormalizeDeathSaveState(request.DeathSaveState, request.DeathSaveSuccesses, request.DeathSaveFailures)));
    cmd.Parameters.AddWithValue("notes", (object?)request.Notes?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("sourceType", (object?)request.SourceType?.Trim() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("sourceId", (object?)request.SourceId ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("sourceMetadata", NpgsqlDbType.Jsonb)
    {
        Value = request.SourceMetadata?.GetRawText() ?? "{}"
    });
}

static string NormalizeCombatantType(string? value)
{
    var normalized = value?.Trim().ToLowerInvariant();
    return normalized is "pc" or "npc" or "monster" ? normalized : "monster";
}

static IReadOnlyList<CombatConditionDto> NormalizeCombatConditions(JsonElement element)
{
    if (element.ValueKind != JsonValueKind.Array)
    {
        return [];
    }
    var conditions = new List<CombatConditionDto>();
    var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    foreach (var item in element.EnumerateArray())
    {
        var condition = item.ValueKind switch
        {
            JsonValueKind.String => CombatConditionFromName(item.GetString()),
            JsonValueKind.Object => CombatConditionFromObject(item),
            _ => null
        };
        if (condition is null || !seen.Add(condition.Slug))
        {
            continue;
        }
        conditions.Add(condition);
        if (conditions.Count >= 20)
        {
            break;
        }
    }
    return conditions;
}

static IReadOnlyList<CombatConditionDto> NormalizeCombatConditionNames(string[]? values) =>
    values?
        .Select(CombatConditionFromName)
        .Where(condition => condition is not null)
        .Select(condition => condition!)
        .DistinctBy(condition => condition.Slug, StringComparer.OrdinalIgnoreCase)
        .Take(20)
        .ToArray() ?? [];

static CombatConditionDto? CombatConditionFromName(string? value)
{
    var name = CompactText(value, 80);
    if (string.IsNullOrWhiteSpace(name))
    {
        return null;
    }
    return new CombatConditionDto(SlugFromName(name), name, "dnd5e", "latest", null, null, null, null);
}

static CombatConditionDto? CombatConditionFromObject(JsonElement item)
{
    var name = JsonText(item, ["name", "label"]) ?? JsonText(item, ["slug"]);
    var slug = JsonText(item, ["slug"]) ?? SlugFromName(name);
    if (string.IsNullOrWhiteSpace(name) && string.IsNullOrWhiteSpace(slug))
    {
        return null;
    }
    name = string.IsNullOrWhiteSpace(name) ? SplitSlug(slug!) : CompactText(name, 80);
    slug = SlugFromName(slug);
    var ruleset = CompactText(JsonText(item, ["ruleset"]), 40);
    var version = CompactText(JsonText(item, ["version"]), 40);
    return new CombatConditionDto(
        slug,
        name!,
        string.IsNullOrWhiteSpace(ruleset) ? "dnd5e" : ruleset,
        string.IsNullOrWhiteSpace(version) ? "latest" : version,
        CompactText(JsonText(item, ["duration"]), 120),
        CompactText(JsonText(item, ["saveAbility"]), 40),
        JsonInt(item, ["saveDc", "dc"], null),
        CompactText(JsonText(item, ["notes"]), 240));
}

static string SlugFromName(string? value)
{
    var normalized = Regex.Replace(value?.Trim().ToLowerInvariant() ?? "", @"[^a-z0-9]+", "-").Trim('-');
    return string.IsNullOrWhiteSpace(normalized) ? "condition" : normalized;
}

static string SplitSlug(string value) => Regex.Replace(value.Trim(), @"[-_]+", " ");

static string NormalizeConcentrationStatus(string? value, bool concentrating)
{
    var normalized = NormalizeToken(value);
    if (concentrating)
    {
        return "active";
    }
    return normalized is "ended" or "broken" ? normalized : "none";
}

static int? ClampDeathSaveCount(int? value) => value is null ? null : Math.Clamp(value.Value, 0, 3);

static string? NormalizeDeathSaveState(string? value, int? successes, int? failures)
{
    var normalized = NormalizeToken(value);
    if (normalized is "stable" or "dead" or "dying")
    {
        return normalized;
    }
    if (failures >= 3)
    {
        return "dead";
    }
    if (successes >= 3)
    {
        return "stable";
    }
    return successes is > 0 || failures is > 0 ? "dying" : null;
}

static string? ValidateCombatantInput(CombatantWriteRequest request)
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return "Combatant name is required.";
    }
    if (request.HpCurrent is < 0 || request.HpMax is < 0 || request.TempHp is < 0)
    {
        return "HP values cannot be negative.";
    }
    if (request.HpCurrent is int hpCurrent && request.HpMax is int hpMax && hpCurrent > hpMax)
    {
        return "Current HP cannot exceed max HP.";
    }
    if (request.ArmorClass is < 0)
    {
        return "Armor class cannot be negative.";
    }
    if (request.DeathSaveSuccesses is < 0 or > 3 || request.DeathSaveFailures is < 0 or > 3)
    {
        return "Death save successes and failures must be between 0 and 3.";
    }
    if (!string.IsNullOrWhiteSpace(request.DeathSaveState) && NormalizeDeathSaveState(request.DeathSaveState, request.DeathSaveSuccesses, request.DeathSaveFailures) is null)
    {
        return "Death save state must be dying, stable, or dead.";
    }
    if (!string.IsNullOrWhiteSpace(request.ConcentrationStatus) && NormalizeConcentrationStatus(request.ConcentrationStatus, request.Concentrating ?? false) is not ("none" or "active" or "ended" or "broken"))
    {
        return "Concentration status must be none, active, ended, or broken.";
    }
    return null;
}

static async Task<bool> CombatantSourceBelongsToScope(CombatantWriteRequest request, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    if (!string.Equals(request.SourceType?.Trim(), "party_character", StringComparison.OrdinalIgnoreCase))
    {
        return true;
    }
    if (request.SourceId is not Guid partyMemberId)
    {
        return false;
    }
    return await LoadPartyCharacter(partyMemberId, campaignId, clientOwnerId, db) is not null;
}

static async Task<CombatDto?> AdvanceCombatTurn(Guid combatId, string clientOwnerId, NpgsqlDataSource db, int direction)
{
    var combat = await LoadCombat(combatId, clientOwnerId, db);
    if (combat is null || combat.EndedAt is not null)
    {
        return null;
    }
    if (combat.Combatants.Count == 0)
    {
        return combat;
    }

    var nextIndex = combat.CurrentTurnIndex + direction;
    var nextRound = combat.RoundNumber;
    if (nextIndex >= combat.Combatants.Count)
    {
        nextIndex = 0;
        nextRound += 1;
    }
    else if (nextIndex < 0)
    {
        nextIndex = combat.RoundNumber > 1 ? combat.Combatants.Count - 1 : 0;
        nextRound = Math.Max(1, combat.RoundNumber - 1);
    }

    const string sql = """
        UPDATE combats
        SET current_turn_index = @currentTurnIndex,
            round_number = @roundNumber,
            updated_at = now()
        WHERE id = @combatId
          AND client_owner_id = @clientOwnerId
          AND ended_at IS NULL
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("combatId", combatId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("currentTurnIndex", nextIndex);
    cmd.Parameters.AddWithValue("roundNumber", nextRound);
    await cmd.ExecuteNonQueryAsync();
    return await LoadCombat(combatId, clientOwnerId, db);
}

static async Task<CombatDto> StartCombatFromEncounter(
    EncounterPlanDto encounter,
    Guid? sessionId,
    IReadOnlyList<PartyCharacterDto> party,
    string clientOwnerId,
    NpgsqlDataSource db)
{
    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();

    Guid combatId;
    await using (var combatCmd = new NpgsqlCommand("""
        INSERT INTO combats (campaign_id, client_owner_id, session_id, name, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @name, @metadata)
        RETURNING id
        """, connection, transaction))
    {
        combatCmd.Parameters.AddWithValue("campaignId", encounter.CampaignId);
        combatCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        combatCmd.Parameters.Add(new NpgsqlParameter("sessionId", NpgsqlDbType.Uuid) { Value = (object?)sessionId ?? DBNull.Value });
        combatCmd.Parameters.AddWithValue("name", encounter.Title);
        combatCmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
        {
            Value = JsonSerializer.Serialize(new
            {
                clientOwnerId,
                source = "encounter_planner",
                encounterId = encounter.Id,
                difficultyTarget = encounter.DifficultyTarget,
                difficultyEstimate = encounter.DifficultyEstimate
            })
        });
        combatId = (Guid)(await combatCmd.ExecuteScalarAsync())!;
    }

    var turnOrder = 0;
    foreach (var character in party)
    {
        await InsertEncounterCombatant(connection, transaction, combatId, turnOrder++, new EncounterCombatantSeed(
            "pc",
            character.Name,
            null,
            character.CurrentHp,
            character.MaxHp,
            character.TempHp,
            character.ArmorClass,
            character.Conditions,
            false,
            null,
            null,
            character.DeathSaveSuccesses,
            character.DeathSaveFailures,
            null,
            character.Notes,
            "party_character",
            character.Id,
            new
            {
                source = "encounter_start",
                encounterId = encounter.Id,
                character.Level,
                character.ClassSummary,
                character.Ancestry,
                snapshotCopiedAt = DateTimeOffset.UtcNow
            }));
    }

    foreach (var monster in ExpandEncounterMonsters(encounter.Monsters, encounter.Id))
    {
        await InsertEncounterCombatant(connection, transaction, combatId, turnOrder++, monster);
    }

    await using (var updateCmd = new NpgsqlCommand("""
        UPDATE encounters
        SET status = 'active',
            active_combat_id = @combatId,
            updated_at = now()
        WHERE id = @encounterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """, connection, transaction))
    {
        updateCmd.Parameters.AddWithValue("combatId", combatId);
        updateCmd.Parameters.AddWithValue("encounterId", encounter.Id);
        updateCmd.Parameters.AddWithValue("campaignId", encounter.CampaignId);
        updateCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        await updateCmd.ExecuteNonQueryAsync();
    }

    await transaction.CommitAsync();
    return (await LoadCombat(combatId, clientOwnerId, db))!;
}

static async Task InsertEncounterCombatant(
    NpgsqlConnection connection,
    NpgsqlTransaction transaction,
    Guid combatId,
    int turnOrder,
    EncounterCombatantSeed seed)
{
    await using var cmd = new NpgsqlCommand("""
        INSERT INTO combatants
          (combat_id, combatant_type, name, initiative, turn_order, hp_current, hp_max, temp_hp,
           armor_class, conditions, concentrating, concentration_effect, concentration_status,
           death_save_successes, death_save_failures, death_save_state, notes, source_type, source_id, source_metadata)
        VALUES
          (@combatId, @combatantType, @name, @initiative, @turnOrder, @hpCurrent, @hpMax, @tempHp,
           @armorClass, @conditions, @concentrating, @concentrationEffect, @concentrationStatus,
           @deathSaveSuccesses, @deathSaveFailures, @deathSaveState, @notes, @sourceType, @sourceId, @sourceMetadata)
        """, connection, transaction);
    cmd.Parameters.AddWithValue("combatId", combatId);
    cmd.Parameters.AddWithValue("combatantType", seed.CombatantType);
    cmd.Parameters.AddWithValue("name", seed.Name);
    cmd.Parameters.AddWithValue("initiative", (object?)seed.Initiative ?? DBNull.Value);
    cmd.Parameters.AddWithValue("turnOrder", turnOrder);
    cmd.Parameters.AddWithValue("hpCurrent", (object?)seed.HpCurrent ?? DBNull.Value);
    cmd.Parameters.AddWithValue("hpMax", (object?)seed.HpMax ?? DBNull.Value);
    cmd.Parameters.AddWithValue("tempHp", (object?)seed.TempHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("armorClass", (object?)seed.ArmorClass ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("conditions", NpgsqlDbType.Jsonb) { Value = JsonSerializer.Serialize(NormalizeCombatConditionNames(seed.Conditions)) });
    cmd.Parameters.AddWithValue("concentrating", seed.Concentrating);
    cmd.Parameters.AddWithValue("concentrationEffect", BlankToDbNull(seed.ConcentrationEffect));
    cmd.Parameters.AddWithValue("concentrationStatus", seed.Concentrating ? "active" : NormalizeConcentrationStatus(seed.ConcentrationStatus, false));
    cmd.Parameters.AddWithValue("deathSaveSuccesses", (object?)ClampDeathSaveCount(seed.DeathSaveSuccesses) ?? DBNull.Value);
    cmd.Parameters.AddWithValue("deathSaveFailures", (object?)ClampDeathSaveCount(seed.DeathSaveFailures) ?? DBNull.Value);
    cmd.Parameters.AddWithValue("deathSaveState", BlankToDbNull(NormalizeDeathSaveState(seed.DeathSaveState, seed.DeathSaveSuccesses, seed.DeathSaveFailures)));
    cmd.Parameters.AddWithValue("notes", BlankToDbNull(seed.Notes));
    cmd.Parameters.AddWithValue("sourceType", (object?)seed.SourceType ?? DBNull.Value);
    cmd.Parameters.AddWithValue("sourceId", (object?)seed.SourceId ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("sourceMetadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(seed.SourceMetadata)
    });
    await cmd.ExecuteNonQueryAsync();
}

static IReadOnlyList<EncounterCombatantSeed> ExpandEncounterMonsters(JsonElement monsters, Guid encounterId)
{
    if (monsters.ValueKind != JsonValueKind.Array)
    {
        return [];
    }

    var seeds = new List<EncounterCombatantSeed>();
    foreach (var monster in monsters.EnumerateArray())
    {
        var name = JsonText(monster, ["name", "title", "creature"]) ?? "Monster";
        var count = Math.Clamp(JsonInt(monster, ["count", "quantity"], 1) ?? 1, 1, 50);
        var hpMax = JsonInt(monster, ["hpMax", "maxHp", "hitPoints", "hp"], null);
        var hpCurrent = JsonInt(monster, ["hpCurrent", "currentHp"], hpMax);
        var armorClass = JsonInt(monster, ["armorClass", "ac"], null);
        var notes = JsonText(monster, ["role", "notes", "tactics"]);
        var sourceId = JsonGuid(monster, ["rulesMonsterId"]);
        var sourceType = !string.IsNullOrWhiteSpace(JsonText(monster, ["monsterSlug"])) ? "rules_monster" : "encounter";
        for (var index = 1; index <= count; index++)
        {
            seeds.Add(new EncounterCombatantSeed(
                "monster",
                count == 1 ? name : $"{name} {index}",
                null,
                hpCurrent,
                hpMax,
                null,
                armorClass,
                [],
                false,
                null,
                null,
                null,
                null,
                null,
                notes,
                sourceType,
                sourceId ?? encounterId,
                new
                {
                    source = "encounter_start",
                    encounterId,
                    monster = monster.Clone(),
                    quantityIndex = index,
                    quantityTotal = count
                }));
        }
    }
    return seeds;
}

static string AppendEncounterMonster(JsonElement existingMonsters, RulesMonsterDto monster, AddMonsterToEncounterRequest request)
{
    var items = new List<JsonElement>();
    if (existingMonsters.ValueKind == JsonValueKind.Array)
    {
        items.AddRange(existingMonsters.EnumerateArray().Select(item => item.Clone()));
    }
    var quantity = Math.Clamp(request.Quantity ?? 1, 1, 50);
    var entry = EncounterMonsterSnapshot(monster, quantity, request.HpOverride, request.Notes);
    items.Add(JsonDocument.Parse(JsonSerializer.Serialize(entry)).RootElement.Clone());
    return JsonSerializer.Serialize(items);
}

static Dictionary<string, object?> EncounterMonsterSnapshot(RulesMonsterDto monster, int quantity, int? hpOverride, string? notes) =>
    new()
    {
        ["monsterSlug"] = monster.Slug,
        ["ruleset"] = monster.Ruleset,
        ["version"] = monster.Version,
        ["rulesMonsterId"] = monster.Id,
        ["name"] = monster.Name,
        ["displayName"] = monster.Name,
        ["count"] = quantity,
        ["quantity"] = quantity,
        ["hp"] = hpOverride ?? monster.HitPoints,
        ["hitPoints"] = hpOverride ?? monster.HitPoints,
        ["armorClass"] = monster.ArmorClass,
        ["challengeRating"] = monster.ChallengeRating,
        ["cr"] = monster.ChallengeRating,
        ["xp"] = monster.Xp,
        ["type"] = monster.Type,
        ["size"] = monster.Size,
        ["notes"] = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim(),
        ["traits"] = monster.Traits,
        ["actions"] = monster.Actions,
        ["reactions"] = monster.Reactions,
        ["legendaryActions"] = monster.LegendaryActions,
        ["sourcePath"] = monster.SourcePath,
        ["citation"] = monster.Citation
    };

static EncounterCombatantSeed MonsterCombatantSeed(RulesMonsterDto monster, int quantity, int index, AddMonsterToCombatRequest request)
{
    var hp = request.HpOverride ?? monster.HitPoints;
    return new EncounterCombatantSeed(
        "monster",
        quantity == 1 ? monster.Name : $"{monster.Name} {index}",
        request.Initiative,
        hp,
        hp,
        null,
        monster.ArmorClass,
        [],
        false,
        null,
        null,
        null,
        null,
        null,
        string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim(),
        "rules_monster",
        monster.Id,
        new
        {
            source = "monster_library",
            monsterSlug = monster.Slug,
            monster.Ruleset,
            monster.Version,
            copiedAt = DateTimeOffset.UtcNow,
            monster = EncounterMonsterSnapshot(monster, 1, request.HpOverride, request.Notes)
        });
}

static async Task<CampaignMemoryDto> LoadCampaignMemory(Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    var npcs = await LoadMemoryRows<NpcDto>(db, """
        SELECT id, campaign_id, name, role, description, disposition, last_seen_session_id, metadata, created_at, updated_at
        FROM npcs WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, name
        """, campaignId, clientOwnerId, ReadNpc);
    var quests = await LoadMemoryRows<QuestDto>(db, """
        SELECT id, campaign_id, title, status, description, last_seen_session_id, metadata, created_at, updated_at
        FROM quests WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, title
        """, campaignId, clientOwnerId, ReadQuest);
    var locations = await LoadMemoryRows<LocationDto>(db, """
        SELECT id, campaign_id, name, description, location_type, last_seen_session_id, metadata, created_at, updated_at
        FROM locations WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, name
        """, campaignId, clientOwnerId, ReadLocation);
    var encounters = await LoadMemoryRows<EncounterDto>(db, """
        SELECT id, campaign_id, session_id, title, summary, outcome, metadata, created_at
        FROM encounters WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId AND archived_at IS NULL ORDER BY created_at DESC, title
        """, campaignId, clientOwnerId, ReadEncounter);
    var events = await LoadMemoryRows<MemoryEventDto>(db, """
        SELECT id, campaign_id, session_id, event_type, title, description, metadata, created_at
        FROM memory_events WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY created_at DESC LIMIT 50
        """, campaignId, clientOwnerId, ReadMemoryEvent);
    var hooks = await LoadMemoryRows<HookDto>(db, """
        SELECT id, campaign_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata, created_at, updated_at
        FROM hooks WHERE campaign_id = @campaignId AND client_owner_id = @clientOwnerId ORDER BY updated_at DESC, created_at DESC, title
        """, campaignId, clientOwnerId, ReadHook);

    return new CampaignMemoryDto(npcs, quests, locations, encounters, events, hooks);
}

static async Task<List<ContinuityRecordDto>> LoadContinuityRecords(Guid campaignId, string clientOwnerId, NpgsqlDataSource db, bool includeArchived)
{
    var records = new List<ContinuityRecordDto>();
    var sql = """
        SELECT id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
               related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
               created_at, updated_at, archived_at
        FROM continuity_records
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;
    if (!includeArchived)
    {
        sql += "\n          AND archived_at IS NULL\n          AND status <> 'archived'";
    }
    sql += """

        ORDER BY
          CASE status WHEN 'canon' THEN 0 WHEN 'proposed' THEN 1 WHEN 'contradicted' THEN 2 WHEN 'resolved' THEN 3 ELSE 4 END,
          CASE type WHEN 'timeline_event' THEN 0 WHEN 'fact' THEN 1 WHEN 'retcon' THEN 2 WHEN 'hook' THEN 3 WHEN 'rumor' THEN 4 WHEN 'theory' THEN 5 WHEN 'faction_development' THEN 6 ELSE 7 END,
          updated_at DESC,
          created_at DESC
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        records.Add(ReadContinuityRecord(reader));
    }
    return records;
}

static async Task<List<ContinuityRecordDto>> LoadContinuityContext(Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
               related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
               created_at, updated_at, archived_at
        FROM continuity_records
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
          AND (
            status = 'canon'
            OR type IN ('hook', 'rumor', 'theory', 'retcon', 'timeline_event')
            OR status IN ('proposed', 'contradicted')
          )
        ORDER BY
          CASE
            WHEN status = 'canon' AND type = 'fact' THEN 0
            WHEN status = 'canon' AND type = 'timeline_event' THEN 1
            WHEN type = 'retcon' THEN 2
            WHEN type = 'hook' AND status <> 'resolved' THEN 3
            WHEN type IN ('rumor', 'theory') THEN 4
            ELSE 5
          END,
          updated_at DESC,
          created_at DESC
        LIMIT 40
        """;

    var records = new List<ContinuityRecordDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        records.Add(ReadContinuityRecord(reader));
    }
    return records;
}

static async Task<ContinuityRecordDto?> LoadContinuityRecord(Guid recordId, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
               related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
               created_at, updated_at, archived_at
        FROM continuity_records
        WHERE id = @recordId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("recordId", recordId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadContinuityRecord(reader) : null;
}

static async Task<IResult> UpdateContinuityStatus(Guid campaignId, Guid recordId, string status, string? note, NpgsqlDataSource db, ICurrentClientService currentClient)
{
    if (!currentClient.TryGetClientId(out var clientOwnerId, out var clientError))
    {
        return Results.BadRequest(new { error = clientError });
    }

    var metadataSql = string.IsNullOrWhiteSpace(note)
        ? "metadata"
        : "metadata || jsonb_build_object('resolutionNote', @note)";
    var archiveSql = status == "archived" ? "now()" : "archived_at";
    var sql = $"""
        UPDATE continuity_records
        SET status = @status,
            metadata = {metadataSql},
            archived_at = {archiveSql}
        WHERE id = @recordId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
        RETURNING id, campaign_id, client_owner_id, type, title, body, status, occurred_at_text, session_id,
                  related_entity_type, related_entity_id, source_type, source_ref, confidence, tags, metadata,
                  created_at, updated_at, archived_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("recordId", recordId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("status", status);
    if (!string.IsNullOrWhiteSpace(note))
    {
        cmd.Parameters.AddWithValue("note", note.Trim());
    }
    await using var reader = await cmd.ExecuteReaderAsync();
    if (!await reader.ReadAsync())
    {
        return Results.NotFound(new { error = "Continuity record not found." });
    }
    var record = ReadContinuityRecord(reader);
    return Results.Ok(new { id = record.Id, record });
}

static async Task<(string? Type, string? Error)> ValidateContinuityWrite(Guid campaignId, string clientOwnerId, SaveContinuityRecordRequest request, NpgsqlDataSource db)
{
    if (string.IsNullOrWhiteSpace(request.Title))
    {
        return (null, "title is required.");
    }
    if (string.IsNullOrWhiteSpace(request.Body))
    {
        return (null, "body is required.");
    }
    var type = NormalizeContinuityType(request.Type);
    if (type is null)
    {
        return (null, ContinuityTypeError());
    }
    if (request.Status is not null && NormalizeContinuityStatus(request.Status) is null)
    {
        return (null, ContinuityStatusError());
    }
    if (request.SourceType is not null && NormalizeContinuitySourceType(request.SourceType) is null)
    {
        return (null, "sourceType must be manual, chat, session_summary, structured_card, or import.");
    }
    if (request.Confidence is < 0 or > 1)
    {
        return (null, "confidence must be between 0 and 1.");
    }
    if (request.SessionId is Guid sessionId && !await SessionBelongsToCampaignClient(sessionId, campaignId, clientOwnerId, db))
    {
        return (null, "sessionId must belong to this campaign and client.");
    }
    if (request.RelatedEntityId is Guid relatedEntityId)
    {
        var relatedType = NormalizeRelatedEntityType(request.RelatedEntityType);
        if (relatedType is null)
        {
            return (null, "relatedEntityType is required when relatedEntityId is supplied.");
        }
        if (!await RelatedEntityBelongsToCampaignClient(relatedType, relatedEntityId, campaignId, clientOwnerId, db))
        {
            return (null, "relatedEntityId must belong to this campaign and client.");
        }
    }

    return (type, null);
}

static void AddContinuityWriteParameters(NpgsqlCommand cmd, Guid campaignId, string clientOwnerId, SaveContinuityRecordRequest request, string type, string status, string sourceType, JsonElement metadata)
{
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("type", type);
    cmd.Parameters.AddWithValue("title", request.Title.Trim());
    cmd.Parameters.AddWithValue("body", request.Body.Trim());
    cmd.Parameters.AddWithValue("status", status);
    cmd.Parameters.AddWithValue("occurredAtText", BlankToDbNull(request.OccurredAtText));
    cmd.Parameters.Add(new NpgsqlParameter("sessionId", NpgsqlDbType.Uuid) { Value = (object?)request.SessionId ?? DBNull.Value });
    cmd.Parameters.AddWithValue("relatedEntityType", BlankToDbNull(NormalizeRelatedEntityType(request.RelatedEntityType)));
    cmd.Parameters.Add(new NpgsqlParameter("relatedEntityId", NpgsqlDbType.Uuid) { Value = (object?)request.RelatedEntityId ?? DBNull.Value });
    cmd.Parameters.AddWithValue("sourceType", sourceType);
    cmd.Parameters.AddWithValue("sourceRef", BlankToDbNull(request.SourceRef));
    cmd.Parameters.Add(new NpgsqlParameter("confidence", NpgsqlDbType.Numeric) { Value = (object?)request.Confidence ?? DBNull.Value });
    cmd.Parameters.AddWithValue("tags", NormalizeTags(request.Tags));
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = JsonSerializer.Serialize(metadata) });
}

static async Task<bool> RelatedEntityBelongsToCampaignClient(string relatedEntityType, Guid relatedEntityId, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    var table = relatedEntityType switch
    {
        "npc" => "npcs",
        "quest" => "quests",
        "location" => "locations",
        "encounter" => "encounters",
        "hook" => "hooks",
        "party_character" => "party_characters",
        "session" => "sessions",
        _ => null
    };
    if (table is null)
    {
        return false;
    }

    var archivedFilter = table is "encounters" or "party_characters" ? " AND archived_at IS NULL" : "";
    var sql = $"SELECT EXISTS (SELECT 1 FROM {table} WHERE id = @relatedEntityId AND campaign_id = @campaignId AND client_owner_id = @clientOwnerId{archivedFilter})";
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("relatedEntityId", relatedEntityId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    return (bool)(await cmd.ExecuteScalarAsync() ?? false);
}

static JsonElement MergeContinuityMetadata(JsonElement? metadata, string clientOwnerId)
{
    var values = new Dictionary<string, object?> { ["clientOwnerId"] = clientOwnerId };
    if (metadata is JsonElement element && element.ValueKind == JsonValueKind.Object)
    {
        foreach (var property in element.EnumerateObject())
        {
            if (property.NameEquals("clientOwnerId"))
            {
                continue;
            }
            values[property.Name] = property.Value.Clone();
        }
    }
    return JsonDocument.Parse(JsonSerializer.Serialize(values)).RootElement.Clone();
}

static string? NormalizeContinuityType(string? value)
{
    var normalized = NormalizeToken(value);
    return normalized is "fact" or "timeline_event" or "hook" or "rumor" or "theory" or "faction_development" or "retcon" or "contradiction"
        ? normalized
        : null;
}

static string? NormalizeContinuityStatus(string? value)
{
    var normalized = NormalizeToken(value);
    return normalized is "proposed" or "canon" or "contradicted" or "resolved" or "archived" ? normalized : null;
}

static string? NormalizeContinuitySourceType(string? value)
{
    var normalized = NormalizeToken(value);
    return normalized is "manual" or "chat" or "session_summary" or "structured_card" or "import" ? normalized : null;
}

static string? NormalizeRelatedEntityType(string? value)
{
    var normalized = NormalizeToken(value);
    return string.IsNullOrWhiteSpace(normalized) ? null : normalized;
}

static string NormalizeToken(string? value) => Regex.Replace(value?.Trim().ToLowerInvariant() ?? "", @"[\s-]+", "_");

static string[] NormalizeTags(string[]? tags) =>
    (tags ?? [])
        .Select(tag => Regex.Replace(tag.Trim().ToLowerInvariant(), @"\s+", " "))
        .Where(tag => !string.IsNullOrWhiteSpace(tag))
        .Distinct()
        .Take(20)
        .ToArray();

static string ContinuityTypeError() => "type must be fact, timeline_event, hook, rumor, theory, faction_development, retcon, or contradiction.";
static string ContinuityStatusError() => "status must be proposed, canon, contradicted, resolved, or archived.";

static IReadOnlyList<ContinuityWarningDto> CheckContinuity(string textToCheck, IReadOnlyList<ContinuityRecordDto> records)
{
    var warnings = new List<ContinuityWarningDto>();
    var proposalTokens = SignificantContinuityTokens(textToCheck);
    var proposalDates = ContinuityDateTokens(textToCheck);
    var proposalLower = textToCheck.ToLowerInvariant();
    var selectedRecords = records
        .Where(record => record.ArchivedAt is null && record.Status != "archived")
        .Take(120)
        .ToList();

    foreach (var record in selectedRecords)
    {
        var recordText = $"{record.Title} {record.Body} {record.OccurredAtText} {string.Join(" ", record.Tags)}";
        var recordTokens = SignificantContinuityTokens(recordText);
        var overlap = proposalTokens.Intersect(recordTokens).Take(8).ToArray();
        var hasTitleMatch = !string.IsNullOrWhiteSpace(record.Title) && proposalLower.Contains(record.Title.ToLowerInvariant());
        if (!hasTitleMatch && overlap.Length < 2)
        {
            continue;
        }

        var recordDates = ContinuityDateTokens(recordText);
        var dateOverlap = proposalDates.Intersect(recordDates).ToArray();
        var severity = record.Status == "canon" ? "info" : "warning";
        var reason = record.Status == "canon"
            ? "Shares names or terms with established canon. Treat this record as higher authority than ordinary memory."
            : $"Shares names or terms with a {record.Status} {record.Type.Replace("_", " ")} record.";

        if (record.Status == "canon" && LooksContradictory(textToCheck, record.Body))
        {
            severity = "conflict";
            reason = "The proposed text appears to negate, reverse, kill/revive, or reorder something already marked canon.";
        }
        else if (dateOverlap.Length > 0 && record.Status == "canon")
        {
            severity = "warning";
            reason = $"Mentions the same timing marker ({string.Join(", ", dateOverlap)}) as an established canon record.";
        }
        else if (record.Type is "rumor" or "theory" && record.Status != "canon")
        {
            reason = "Matches an unresolved rumor or player theory. Keep it distinct from confirmed canon unless the DM canonizes it.";
        }

        warnings.Add(new ContinuityWarningDto(severity, reason, overlap, dateOverlap, record));
    }

    if (!warnings.Any(warning => warning.Severity == "conflict"))
    {
        warnings.Insert(0, new ContinuityWarningDto(
            "info",
            "No direct contradiction was detected by deterministic title, keyword, status, or timing checks.",
            [],
            [],
            null));
    }

    return warnings
        .OrderBy(warning => warning.Severity == "conflict" ? 0 : warning.Severity == "warning" ? 1 : 2)
        .Take(12)
        .ToArray();
}

static HashSet<string> SignificantContinuityTokens(string value)
{
    var stop = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "about", "after", "again", "before", "being", "could", "from", "have", "into", "near", "that", "their", "there", "this", "what", "when", "where", "with", "would", "party", "session", "campaign"
    };
    return Regex.Matches(value.ToLowerInvariant(), @"[a-z][a-z0-9']{2,}")
        .Select(match => match.Value.Trim('\''))
        .Where(token => token.Length >= 4 && !stop.Contains(token))
        .Take(80)
        .ToHashSet(StringComparer.OrdinalIgnoreCase);
}

static HashSet<string> ContinuityDateTokens(string value) =>
    Regex.Matches(value.ToLowerInvariant(), @"\b(?:session\s+\d+|\d+(?:st|nd|rd|th)\s+of\s+[a-z]+|before\s+the\s+[a-z][a-z ]{2,24}|after\s+the\s+[a-z][a-z ]{2,24}|next\s+new\s+moon)\b")
        .Select(match => Regex.Replace(match.Value.Trim(), @"\s+", " "))
        .ToHashSet(StringComparer.OrdinalIgnoreCase);

static bool LooksContradictory(string proposed, string canon)
{
    var proposedLower = proposed.ToLowerInvariant();
    var canonLower = canon.ToLowerInvariant();
    var negates = Regex.IsMatch(proposedLower, @"\b(no longer|never|not|instead|actually|retcon|contradict|false|wrong)\b");
    var lifeConflict = (Regex.IsMatch(proposedLower, @"\b(dead|killed|dies|death)\b") && Regex.IsMatch(canonLower, @"\b(alive|escaped|survived|met|spoke)\b"))
        || (Regex.IsMatch(proposedLower, @"\b(alive|survived|returns|revived)\b") && Regex.IsMatch(canonLower, @"\b(dead|killed|died|death)\b"));
    var timingConflict = Regex.IsMatch(proposedLower, @"\b(before|after)\b") && Regex.IsMatch(canonLower, @"\b(before|after|session\s+\d+)\b");
    return negates || lifeConflict || timingConflict;
}

static async Task<PartyCharacterDto?> LoadPartyCharacter(Guid characterId, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, name, player_name, ancestry, class_summary, level, armor_class,
               hp_max, hp_current, temp_hp, initiative_modifier, passive_perception, passive_insight,
               passive_investigation, saving_throw_proficiencies, skill_proficiencies, languages,
               senses, speed, spellcasting, limited_resources, conditions, death_save_successes,
               death_save_failures, notes, metadata, created_at, updated_at
        FROM party_characters
        WHERE id = @characterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
          AND EXISTS (
            SELECT 1 FROM campaigns c
            WHERE c.id = party_characters.campaign_id
              AND c.archived_at IS NULL
          )
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadPartyCharacter(reader) : null;
}

static async Task<List<PartyCharacterEventDto>> LoadPartyEvents(string sql, NpgsqlDataSource db, Action<NpgsqlCommand> bind)
{
    var events = new List<PartyCharacterEventDto>();
    await using var cmd = db.CreateCommand(sql);
    bind(cmd);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        events.Add(ReadPartyCharacterEvent(reader));
    }

    return events;
}

static void AddPartyCharacterParameters(NpgsqlCommand cmd, PartyCharacterWriteRequest request)
{
    cmd.Parameters.AddWithValue("playerName", BlankToDbNull(request.PlayerName));
    cmd.Parameters.AddWithValue("ancestry", BlankToDbNull(request.Ancestry));
    cmd.Parameters.AddWithValue("classSummary", BlankToDbNull(request.ClassSummary));
    cmd.Parameters.AddWithValue("level", request.Level < 1 ? 1 : request.Level);
    cmd.Parameters.AddWithValue("armorClass", (object?)request.ArmorClass ?? DBNull.Value);
    cmd.Parameters.AddWithValue("maxHp", (object?)request.MaxHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("currentHp", (object?)request.CurrentHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("tempHp", (object?)request.TempHp ?? DBNull.Value);
    cmd.Parameters.AddWithValue("initiativeModifier", (object?)request.InitiativeModifier ?? DBNull.Value);
    cmd.Parameters.AddWithValue("passivePerception", (object?)request.PassivePerception ?? DBNull.Value);
    cmd.Parameters.AddWithValue("passiveInsight", (object?)request.PassiveInsight ?? DBNull.Value);
    cmd.Parameters.AddWithValue("passiveInvestigation", (object?)request.PassiveInvestigation ?? DBNull.Value);
    AddTextArrayParameter(cmd, "savingThrowProficiencies", request.SavingThrowProficiencies);
    AddTextArrayParameter(cmd, "skillProficiencies", request.SkillProficiencies);
    AddTextArrayParameter(cmd, "languages", request.Languages);
    AddTextArrayParameter(cmd, "senses", request.Senses);
    cmd.Parameters.AddWithValue("speed", BlankToDbNull(request.Speed));
    cmd.Parameters.AddWithValue("spellcasting", BlankToDbNull(request.Spellcasting));
    cmd.Parameters.Add(new NpgsqlParameter("limitedResources", NpgsqlDbType.Jsonb)
    {
        Value = request.LimitedResources?.GetRawText() ?? "{}"
    });
    AddTextArrayParameter(cmd, "conditions", request.Conditions);
    cmd.Parameters.AddWithValue("deathSaveSuccesses", (object?)request.DeathSaveSuccesses ?? DBNull.Value);
    cmd.Parameters.AddWithValue("deathSaveFailures", (object?)request.DeathSaveFailures ?? DBNull.Value);
    cmd.Parameters.AddWithValue("notes", BlankToDbNull(request.Notes));
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = request.Metadata?.GetRawText() ?? "{}"
    });
}

static void AddTextArrayParameter(NpgsqlCommand cmd, string name, string[]? values)
{
    var normalized = NormalizeStringArray(values);
    cmd.Parameters.Add(new NpgsqlParameter(name, NpgsqlDbType.Array | NpgsqlDbType.Text)
    {
        Value = normalized.Length > 0 ? normalized : DBNull.Value
    });
}

static string[] NormalizeStringArray(string[]? values) =>
    values?
        .Select(value => value.Trim())
        .Where(value => !string.IsNullOrWhiteSpace(value))
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .Take(30)
        .ToArray() ?? [];

static object BlankToDbNull(string? value) =>
    string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();

static string? NormalizePromptSuggestionMode(string? mode)
{
    var normalized = string.IsNullOrWhiteSpace(mode) ? "auto" : mode.Trim().ToLowerInvariant();
    return normalized is "auto" or "rules" or "npc" or "character" or "encounter" or "recap" or "summarize" ? normalized : null;
}

static string? NormalizeStructuredImageOutputType(string? type)
{
    var normalized = string.IsNullOrWhiteSpace(type) ? "" : type.Trim().ToLowerInvariant();
    return normalized is "npc" or "character" or "encounter" ? normalized : null;
}

static string? NormalizeImageStylePreset(string? preset)
{
    var normalized = string.IsNullOrWhiteSpace(preset) ? "cinematic" : preset.Trim().ToLowerInvariant().Replace("_", " ");
    return normalized is "cinematic" or "parchment sketch" or "combat stance" or "anime"
        ? normalized
        : null;
}

static bool ImageStylePresetAllowedForOutputType(string outputType, string stylePreset) =>
    outputType switch
    {
        "character" => stylePreset is "cinematic" or "parchment sketch" or "combat stance" or "anime",
        "npc" => stylePreset is "cinematic" or "parchment sketch" or "anime",
        "encounter" => stylePreset is "cinematic" or "anime",
        _ => false
    };

static string ImageStylePresetErrorMessage(string outputType) =>
    outputType switch
    {
        "character" => "stylePreset must be cinematic, parchment sketch, combat stance, or anime for character.",
        "npc" => "stylePreset must be cinematic, parchment sketch, or anime for npc.",
        "encounter" => "stylePreset must be cinematic or anime for encounter.",
        _ => "stylePreset must match the selected structuredOutputType."
    };

static Dictionary<string, object?> BuildStructuredMetadata(string clientOwnerId, IEnumerable<KeyValuePair<string, object?>> values, SaveImageMetadata? image, string? imageOutputType = null)
{
    var metadata = new Dictionary<string, object?>
    {
        ["source"] = "structured_output",
        ["clientOwnerId"] = clientOwnerId
    };

    foreach (var (key, value) in values)
    {
        metadata[key] = value;
    }

    foreach (var (key, value) in BuildValidatedImageMetadata(image, imageOutputType))
    {
        metadata[key] = value;
    }

    return metadata;
}

static Dictionary<string, object?> BuildValidatedImageMetadata(SaveImageMetadata? image, string? imageOutputType = null)
{
    var metadata = new Dictionary<string, object?>();
    if (image is null)
    {
        return metadata;
    }

    var imageUrl = ValidateImageUrl(image.ImageUrl);
    var imagePrompt = CompactText(image.ImagePrompt, 1500);
    var provider = ValidateImageProvider(image.ImageProvider);
    var model = CompactText(image.ImageModel, 120);
    var stylePreset = NormalizeImageStylePreset(image.ImageStylePreset);
    if (stylePreset is not null && imageOutputType is not null && !ImageStylePresetAllowedForOutputType(imageOutputType, stylePreset))
    {
        stylePreset = null;
    }
    var generatedAt = image.ImageGeneratedAt is DateTimeOffset timestamp
        ? timestamp.UtcDateTime.ToString("O")
        : null;

    if (imageUrl is not null) metadata["imageUrl"] = imageUrl;
    if (!string.IsNullOrWhiteSpace(imagePrompt)) metadata["imagePrompt"] = imagePrompt;
    if (provider is not null) metadata["imageProvider"] = provider;
    if (!string.IsNullOrWhiteSpace(model)) metadata["imageModel"] = model;
    if (generatedAt is not null) metadata["imageGeneratedAt"] = generatedAt;
    if (stylePreset is not null) metadata["imageStylePreset"] = stylePreset;
    return metadata;
}

static string? ValidateImageUrl(string? value)
{
    if (string.IsNullOrWhiteSpace(value))
    {
        return null;
    }

    var trimmed = value.Trim();
    if (trimmed.Length > 4096)
    {
        return null;
    }
    if (trimmed.StartsWith("data:image/svg+xml", StringComparison.OrdinalIgnoreCase))
    {
        return trimmed;
    }
    if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http")
    {
        return trimmed;
    }
    return null;
}

static string? ValidateImageProvider(string? value)
{
    var normalized = string.IsNullOrWhiteSpace(value) ? "" : value.Trim().ToLowerInvariant();
    return normalized is "mock" or "gemini" or "vertex" ? normalized : null;
}

static bool TryPrepareUploadDocument(UploadDocumentRequest request, out PreparedUploadDocument upload, out string validationError)
{
    upload = new PreparedUploadDocument("", "", "rules", null);
    validationError = "";

    if (string.IsNullOrWhiteSpace(request.Title))
    {
        validationError = "Give this Campaign Knowledge entry a title.";
        return false;
    }

    if (string.IsNullOrWhiteSpace(request.Content))
    {
        validationError = "Add a .txt or .md file, or paste some campaign knowledge first.";
        return false;
    }

    var contentBytes = Encoding.UTF8.GetByteCount(request.Content);
    if (contentBytes > DocumentUploadRules.MaxUploadBytes)
    {
        validationError = "That file is too large. Campaign Knowledge supports files up to 2 MB.";
        return false;
    }

    var sourceType = string.IsNullOrWhiteSpace(request.SourceType) ? "rules" : request.SourceType.Trim().ToLowerInvariant();
    if (!DocumentUploadRules.AllowedSourceTypes.Contains(sourceType))
    {
        validationError = "Choose Rules or Homebrew as the document type.";
        return false;
    }

    var originalFilename = NormalizeUploadFilename(request.OriginalFilename);
    if (!string.IsNullOrWhiteSpace(request.OriginalFilename) && originalFilename is null)
    {
        validationError = "Choose a .txt or .md file with a readable file name.";
        return false;
    }

    if (originalFilename is not null)
    {
        var extension = Path.GetExtension(originalFilename).ToLowerInvariant();
        if (!DocumentUploadRules.AllowedExtensions.Contains(extension))
        {
            validationError = "Choose a .txt or .md file for Campaign Knowledge.";
            return false;
        }
    }

    upload = new PreparedUploadDocument(
        request.Title.Trim(),
        request.Content.Trim(),
        sourceType,
        originalFilename);
    return true;
}

static string? NormalizeUploadFilename(string? filename)
{
    if (string.IsNullOrWhiteSpace(filename))
    {
        return null;
    }

    var safeName = Path.GetFileName(filename.Trim());
    safeName = Regex.Replace(safeName, @"[\p{C}]", "");
    safeName = Regex.Replace(safeName, @"[^A-Za-z0-9._ -]+", "-");
    safeName = Regex.Replace(safeName, @"\s+", " ").Trim();
    if (string.IsNullOrWhiteSpace(safeName))
    {
        return null;
    }

    if (safeName.Length <= DocumentUploadRules.MaxFilenameLength)
    {
        return safeName;
    }

    var extension = Path.GetExtension(safeName);
    var basename = Path.GetFileNameWithoutExtension(safeName);
    var maxBasenameLength = Math.Max(1, DocumentUploadRules.MaxFilenameLength - extension.Length);
    return basename[..Math.Min(basename.Length, maxBasenameLength)] + extension;
}

static string? ValidatePartyCharacterInput(int level, int? currentHp, int? maxHp, int? tempHp, int? deathSaveSuccesses, int? deathSaveFailures)
{
    if (level < 1)
    {
        return "Level must be at least 1.";
    }
    if (currentHp is < 0 || maxHp is < 0 || tempHp is < 0)
    {
        return "HP values cannot be negative.";
    }
    if (currentHp is not null && maxHp is not null && currentHp > maxHp + (tempHp ?? 0))
    {
        return "Current HP cannot be greater than max HP unless temp HP covers the excess.";
    }
    if (deathSaveSuccesses is < 0 or > 3 || deathSaveFailures is < 0 or > 3)
    {
        return "Death saves must be between 0 and 3.";
    }
    return null;
}

static string BuildPartyUpdateTitle(PartyCharacterDto before, PartyCharacterDto after)
{
    if (before.Level != after.Level)
    {
        return $"Level changed to {after.Level}";
    }
    if (before.CurrentHp != after.CurrentHp || before.TempHp != after.TempHp)
    {
        return "HP updated";
    }
    return "Character updated";
}

static async Task<PartyCharacterEventDto> InsertPartyEvent(
    NpgsqlDataSource db,
    Guid campaignId,
    string clientOwnerId,
    Guid characterId,
    string eventType,
    string? title,
    string? description,
    PartyCharacterDto? beforeState,
    PartyCharacterDto? afterState,
    Guid? sessionId)
{
    const string sql = """
        INSERT INTO party_character_events
          (campaign_id, client_owner_id, character_id, event_type, title, description, before_state, after_state, session_id)
        VALUES
          (@campaignId, @clientOwnerId, @characterId, @eventType, @title, @description, @beforeState, @afterState, @sessionId)
        RETURNING id, campaign_id, character_id, event_type, title, description, before_state, after_state, session_id, created_at
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("characterId", characterId);
    cmd.Parameters.AddWithValue("eventType", eventType);
    cmd.Parameters.AddWithValue("title", BlankToDbNull(title));
    cmd.Parameters.AddWithValue("description", BlankToDbNull(description));
    cmd.Parameters.Add(new NpgsqlParameter("beforeState", NpgsqlDbType.Jsonb)
    {
        Value = beforeState is null ? DBNull.Value : JsonSerializer.Serialize(beforeState)
    });
    cmd.Parameters.Add(new NpgsqlParameter("afterState", NpgsqlDbType.Jsonb)
    {
        Value = afterState is null ? DBNull.Value : JsonSerializer.Serialize(afterState)
    });
    cmd.Parameters.AddWithValue("sessionId", (object?)sessionId ?? DBNull.Value);

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return ReadPartyCharacterEvent(reader);
}

static async Task<DocumentDto?> LoadDocument(Guid documentId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT kd.id, kd.campaign_id, kd.source_type, kd.title, kd.original_filename, kd.content, kd.metadata, kd.created_at,
          count(kc.id)::int AS chunk_count
        FROM knowledge_documents kd
        LEFT JOIN knowledge_chunks kc ON kc.document_id = kd.id
        WHERE kd.id = @documentId
        GROUP BY kd.id
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("documentId", documentId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadDocument(reader, includeContent: true) : null;
}

static async Task<SessionDto?> LoadSession(Guid sessionId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, session_number, title, raw_notes, summary, status, created_at, updated_at
        FROM sessions
        WHERE id = @sessionId
          AND client_owner_id = @clientOwnerId
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("sessionId", sessionId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadSession(reader) : null;
}

static async Task<bool> SessionBelongsToCampaignClient(Guid sessionId, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT EXISTS (
          SELECT 1 FROM sessions
          WHERE id = @sessionId
            AND campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
        )
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("sessionId", sessionId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    var result = await cmd.ExecuteScalarAsync();
    return result is bool value && value;
}

static string? NormalizeHookStatus(string? status)
{
    var normalized = string.IsNullOrWhiteSpace(status) ? "open" : status.Trim().ToLowerInvariant();
    return normalized is "open" or "rumor" or "lead" or "active" or "resolved" or "dropped" ? normalized : null;
}

static string HookStatusError()
{
    return "status must be open, rumor, lead, active, resolved, or dropped.";
}

static async Task SaveSessionMemory(SessionDto session, SessionSummaryResponse summary, string clientOwnerId, NpgsqlDataSource db)
{
    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();

    await using (var cmd = new NpgsqlCommand("UPDATE sessions SET summary = @summary, status = 'summarized' WHERE id = @sessionId AND client_owner_id = @clientOwnerId", connection, transaction))
    {
        cmd.Parameters.AddWithValue("summary", summary.Summary);
        cmd.Parameters.AddWithValue("sessionId", session.Id);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        await cmd.ExecuteNonQueryAsync();
    }

    await using (var cleanup = new NpgsqlCommand("""
        DELETE FROM encounters
        WHERE session_id = @sessionId
          AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output';
        DELETE FROM hooks
        WHERE session_id = @sessionId
          AND COALESCE(metadata->>'source', 'session_summary') = 'session_summary';
        DELETE FROM memory_events WHERE session_id = @sessionId;
        DELETE FROM npcs WHERE last_seen_session_id = @sessionId;
        DELETE FROM quests WHERE last_seen_session_id = @sessionId;
        DELETE FROM locations WHERE last_seen_session_id = @sessionId;
        """, connection, transaction))
    {
        cleanup.Parameters.AddWithValue("sessionId", session.Id);
        await cleanup.ExecuteNonQueryAsync();
    }

    foreach (var npc in summary.Npcs)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO npcs (campaign_id, client_owner_id, name, role, description, disposition, last_seen_session_id, metadata)
            VALUES (@campaignId, @clientOwnerId, @name, @role, @description, @disposition, @sessionId, @metadata)
            ON CONFLICT (campaign_id, client_owner_id, name) DO UPDATE
            SET role = COALESCE(EXCLUDED.role, npcs.role),
                description = COALESCE(EXCLUDED.description, npcs.description),
                disposition = COALESCE(EXCLUDED.disposition, npcs.disposition),
                last_seen_session_id = EXCLUDED.last_seen_session_id,
                metadata = npcs.metadata || EXCLUDED.metadata
            """, connection, transaction);
        cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        cmd.Parameters.AddWithValue("name", npc.Name);
        cmd.Parameters.AddWithValue("role", (object?)npc.Role ?? DBNull.Value);
        cmd.Parameters.AddWithValue("description", (object?)npc.Description ?? DBNull.Value);
        cmd.Parameters.AddWithValue("disposition", (object?)npc.Disposition ?? DBNull.Value);
        cmd.Parameters.AddWithValue("sessionId", session.Id);
        cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = "{}" });
        await cmd.ExecuteNonQueryAsync();
    }

    foreach (var quest in summary.Quests)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO quests (campaign_id, client_owner_id, title, status, description, last_seen_session_id, metadata)
            VALUES (@campaignId, @clientOwnerId, @title, @status, @description, @sessionId, @metadata)
            ON CONFLICT (campaign_id, client_owner_id, title) DO UPDATE
            SET status = EXCLUDED.status,
                description = COALESCE(EXCLUDED.description, quests.description),
                last_seen_session_id = EXCLUDED.last_seen_session_id,
                metadata = quests.metadata || EXCLUDED.metadata
            """, connection, transaction);
        cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        cmd.Parameters.AddWithValue("title", quest.Title);
        cmd.Parameters.AddWithValue("status", string.IsNullOrWhiteSpace(quest.Status) ? "open" : quest.Status);
        cmd.Parameters.AddWithValue("description", (object?)quest.Description ?? DBNull.Value);
        cmd.Parameters.AddWithValue("sessionId", session.Id);
        cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = "{}" });
        await cmd.ExecuteNonQueryAsync();
    }

    foreach (var location in summary.Locations)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO locations (campaign_id, client_owner_id, name, description, location_type, last_seen_session_id, metadata)
            VALUES (@campaignId, @clientOwnerId, @name, @description, @locationType, @sessionId, @metadata)
            ON CONFLICT (campaign_id, client_owner_id, name) DO UPDATE
            SET description = COALESCE(EXCLUDED.description, locations.description),
                location_type = COALESCE(EXCLUDED.location_type, locations.location_type),
                last_seen_session_id = EXCLUDED.last_seen_session_id,
                metadata = locations.metadata || EXCLUDED.metadata
            """, connection, transaction);
        cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        cmd.Parameters.AddWithValue("name", location.Name);
        cmd.Parameters.AddWithValue("description", (object?)location.Description ?? DBNull.Value);
        cmd.Parameters.AddWithValue("locationType", (object?)location.LocationType ?? DBNull.Value);
        cmd.Parameters.AddWithValue("sessionId", session.Id);
        cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = "{}" });
        await cmd.ExecuteNonQueryAsync();
    }

    foreach (var encounter in summary.Encounters)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO encounters (campaign_id, client_owner_id, session_id, title, summary, outcome, metadata)
            VALUES (@campaignId, @clientOwnerId, @sessionId, @title, @summary, @outcome, @metadata)
            ON CONFLICT (campaign_id, client_owner_id, title) DO UPDATE
            SET session_id = EXCLUDED.session_id,
                summary = COALESCE(EXCLUDED.summary, encounters.summary),
                outcome = COALESCE(EXCLUDED.outcome, encounters.outcome),
                metadata = encounters.metadata || EXCLUDED.metadata
            WHERE COALESCE(encounters.metadata->>'source', 'session_summary') <> 'structured_output'
            """, connection, transaction);
        cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
        cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        cmd.Parameters.AddWithValue("sessionId", session.Id);
        cmd.Parameters.AddWithValue("title", encounter.Title);
        cmd.Parameters.AddWithValue("summary", (object?)encounter.Summary ?? DBNull.Value);
        cmd.Parameters.AddWithValue("outcome", (object?)encounter.Outcome ?? DBNull.Value);
        cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = "{}" });
        await cmd.ExecuteNonQueryAsync();
    }

    foreach (var evt in summary.ImportantEvents)
    {
        await InsertMemoryEvent(connection, transaction, session, clientOwnerId, "important_event", evt, evt);
    }
    foreach (var hook in summary.UnresolvedHooks)
    {
        await InsertMemoryEvent(connection, transaction, session, clientOwnerId, "unresolved_hook", hook, hook);
        await InsertHook(connection, transaction, session, clientOwnerId, hook, hook, "open", null, "session_summary", session.Title, "session_summary");
    }

    await transaction.CommitAsync();
}

static async Task<ClearSessionMemoryResult> ClearSessionMemory(SessionDto session, string clientOwnerId, NpgsqlDataSource db)
{
    await using var connection = await db.OpenConnectionAsync();
    await using var transaction = await connection.BeginTransactionAsync();

    await using var cmd = new NpgsqlCommand("""
        WITH updated_session AS (
          UPDATE sessions
          SET summary = NULL,
              status = 'active',
              updated_at = now()
          WHERE id = @sessionId
            AND campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
          RETURNING 1
        ),
        deleted_documents AS (
          DELETE FROM knowledge_documents
          WHERE campaign_id = @campaignId
            AND source_type = 'campaign_memory'
            AND metadata->>'sessionId' = @sessionIdText
            AND metadata->>'clientOwnerId' = @clientOwnerId
            AND COALESCE(metadata->>'memoryType', 'session') = 'session'
          RETURNING 1
        ),
        deleted_encounters AS (
          DELETE FROM encounters
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output'
          RETURNING 1
        ),
        deleted_hooks AS (
          DELETE FROM hooks
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') = 'session_summary'
          RETURNING 1
        ),
        deleted_events AS (
          DELETE FROM memory_events
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output'
          RETURNING 1
        ),
        deleted_npcs AS (
          DELETE FROM npcs
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND last_seen_session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output'
          RETURNING 1
        ),
        deleted_quests AS (
          DELETE FROM quests
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND last_seen_session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output'
          RETURNING 1
        ),
        deleted_locations AS (
          DELETE FROM locations
          WHERE campaign_id = @campaignId
            AND client_owner_id = @clientOwnerId
            AND last_seen_session_id = @sessionId
            AND COALESCE(metadata->>'source', 'session_summary') <> 'structured_output'
          RETURNING 1
        )
        SELECT
          (SELECT count(*)::int FROM deleted_events),
          (SELECT count(*)::int FROM deleted_hooks),
          (SELECT count(*)::int FROM deleted_npcs),
          (SELECT count(*)::int FROM deleted_quests),
          (SELECT count(*)::int FROM deleted_locations),
          (SELECT count(*)::int FROM deleted_encounters),
          (SELECT count(*)::int FROM deleted_documents)
        """, connection, transaction);

    cmd.Parameters.AddWithValue("sessionId", session.Id);
    cmd.Parameters.AddWithValue("sessionIdText", session.Id.ToString());
    cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);

    ClearSessionMemoryResult result;
    await using (var reader = await cmd.ExecuteReaderAsync())
    {
        await reader.ReadAsync();
        result = new ClearSessionMemoryResult(
            reader.GetInt32(0),
            reader.GetInt32(1),
            reader.GetInt32(2),
            reader.GetInt32(3),
            reader.GetInt32(4),
            reader.GetInt32(5),
            reader.GetInt32(6));
    }
    await transaction.CommitAsync();
    return result;
}

static async Task InsertMemoryEvent(NpgsqlConnection connection, NpgsqlTransaction transaction, SessionDto session, string clientOwnerId, string type, string title, string description)
{
    await using var cmd = new NpgsqlCommand("""
        INSERT INTO memory_events (campaign_id, client_owner_id, session_id, event_type, title, description, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @eventType, @title, @description, @metadata)
        """, connection, transaction);
    cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionId", session.Id);
    cmd.Parameters.AddWithValue("eventType", type);
    cmd.Parameters.AddWithValue("title", title.Length > 120 ? title[..120] : title);
    cmd.Parameters.AddWithValue("description", description);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb) { Value = "{}" });
    await cmd.ExecuteNonQueryAsync();
}

static async Task InsertHook(
    NpgsqlConnection connection,
    NpgsqlTransaction transaction,
    SessionDto session,
    string clientOwnerId,
    string title,
    string description,
    string status,
    string? resolution,
    string? relatedEntityType,
    string? relatedEntityName,
    string source)
{
    await using var cmd = new NpgsqlCommand("""
        INSERT INTO hooks (campaign_id, client_owner_id, session_id, title, description, status, resolution, related_entity_type, related_entity_name, metadata)
        VALUES (@campaignId, @clientOwnerId, @sessionId, @title, @description, @status, @resolution, @relatedEntityType, @relatedEntityName, @metadata)
        """, connection, transaction);
    cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("sessionId", session.Id);
    cmd.Parameters.AddWithValue("title", title.Length > 160 ? title[..160] : title);
    cmd.Parameters.AddWithValue("description", description);
    cmd.Parameters.AddWithValue("status", status);
    cmd.Parameters.AddWithValue("resolution", (object?)resolution ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityType", (object?)relatedEntityType ?? DBNull.Value);
    cmd.Parameters.AddWithValue("relatedEntityName", (object?)relatedEntityName ?? DBNull.Value);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new { source, clientOwnerId })
    });
    await cmd.ExecuteNonQueryAsync();
}

static async Task<DocumentDto> CreateMemoryDocument(SessionDto session, SessionSummaryResponse summary, string clientOwnerId, NpgsqlDataSource db)
{
    const string deleteSql = """
        DELETE FROM knowledge_documents
        WHERE campaign_id = @campaignId
          AND source_type = 'campaign_memory'
          AND metadata->>'sessionId' = @sessionId
          AND metadata->>'clientOwnerId' = @clientOwnerId
          AND COALESCE(metadata->>'memoryType', 'session') = 'session'
        """;
    await using (var deleteCmd = db.CreateCommand(deleteSql))
    {
        deleteCmd.Parameters.AddWithValue("campaignId", session.CampaignId);
        deleteCmd.Parameters.AddWithValue("sessionId", session.Id.ToString());
        deleteCmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
        await deleteCmd.ExecuteNonQueryAsync();
    }

    var content = BuildMemoryDocumentContent(session, summary);
    const string insertSql = """
        INSERT INTO knowledge_documents (campaign_id, source_type, title, original_filename, content, metadata)
        VALUES (@campaignId, 'campaign_memory', @title, NULL, @content, @metadata)
        RETURNING id, campaign_id, source_type, title, original_filename, content, metadata, created_at,
          (SELECT count(*)::int FROM knowledge_chunks WHERE document_id = knowledge_documents.id) AS chunk_count
        """;

    await using var cmd = db.CreateCommand(insertSql);
    cmd.Parameters.AddWithValue("campaignId", session.CampaignId);
    cmd.Parameters.AddWithValue("title", $"Session {session.SessionNumber} Memory - {session.Title}");
    cmd.Parameters.AddWithValue("content", content);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            status = "uploaded",
            memoryType = "session",
            sessionId = session.Id,
            sessionNumber = session.SessionNumber,
            clientOwnerId
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return ReadDocument(reader, includeContent: true);
}

static async Task<DocumentDto> CreateEncounterMemoryDocument(EncounterDto encounter, SaveEncounterRequest request, string clientOwnerId, NpgsqlDataSource db)
{
    var content = BuildEncounterMemoryDocumentContent(encounter, request);
    const string sql = """
        WITH existing AS (
          SELECT id
          FROM knowledge_documents
          WHERE campaign_id = @campaignId
            AND source_type = 'campaign_memory'
            AND metadata->>'clientOwnerId' = @clientOwnerId
            AND metadata->>'encounterId' = @encounterId
          LIMIT 1
        ),
        updated AS (
          UPDATE knowledge_documents
          SET title = @title,
              content = @content,
              metadata = metadata || @metadata
          WHERE id IN (SELECT id FROM existing)
          RETURNING id, campaign_id, source_type, title, original_filename, content, metadata, created_at,
            (SELECT count(*)::int FROM knowledge_chunks WHERE document_id = knowledge_documents.id) AS chunk_count
        ),
        inserted AS (
          INSERT INTO knowledge_documents (campaign_id, source_type, title, original_filename, content, metadata)
          SELECT @campaignId, 'campaign_memory', @title, NULL, @content, @metadata
          WHERE NOT EXISTS (SELECT 1 FROM updated)
          RETURNING id, campaign_id, source_type, title, original_filename, content, metadata, created_at,
            (SELECT count(*)::int FROM knowledge_chunks WHERE document_id = knowledge_documents.id) AS chunk_count
        )
        SELECT * FROM updated
        UNION ALL
        SELECT * FROM inserted
        LIMIT 1
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", encounter.CampaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    cmd.Parameters.AddWithValue("encounterId", encounter.Id.ToString());
    cmd.Parameters.AddWithValue("title", $"Encounter Memory - {encounter.Title}");
    cmd.Parameters.AddWithValue("content", content);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(new
        {
            status = "uploaded",
            memoryType = "encounter",
            encounterId = encounter.Id,
            sessionId = encounter.SessionId,
            clientOwnerId
        })
    });

    await using var reader = await cmd.ExecuteReaderAsync();
    await reader.ReadAsync();
    return ReadDocument(reader, includeContent: true);
}

static string BuildMemoryDocumentContent(SessionDto session, SessionSummaryResponse summary)
{
    return $"""
        # Session {session.SessionNumber}: {session.Title}

        ## Summary
        {summary.Summary}

        ## Important Events
        {string.Join("\n", summary.ImportantEvents.Select(item => $"- {item}"))}

        ## NPCs
        {string.Join("\n", summary.Npcs.Select(item => $"- {item.Name}: {item.Description ?? item.Role ?? "Noted NPC"}"))}

        ## Locations
        {string.Join("\n", summary.Locations.Select(item => $"- {item.Name}: {item.Description ?? item.LocationType ?? "Noted location"}"))}

        ## Quests
        {string.Join("\n", summary.Quests.Select(item => $"- {item.Title}: {item.Description ?? item.Status}"))}

        ## Unresolved Hooks
        {string.Join("\n", summary.UnresolvedHooks.Select(item => $"- {item}"))}
        """;
}

static string BuildEncounterMemoryDocumentContent(EncounterDto encounter, SaveEncounterRequest request)
{
    var monsters = CompactJsonArray(request.Monsters);
    var hazards = CompactJsonArray(request.Hazards);
    var rewards = CompactList(request.Rewards);
    var hooks = CompactList(request.CampaignHooks is { Length: > 0 } ? request.CampaignHooks : request.Hooks);
    return string.Join("\n", new[]
    {
        $"# Encounter: {CompactText(encounter.Title, 120)}",
        $"Difficulty: {CompactText(request.DifficultyTarget ?? request.Difficulty, 60)}",
        $"Environment: {CompactText(request.Environment, 120)}",
        $"Objective: {CompactText(request.Objective, 180)}",
        $"Monsters: {monsters}",
        $"Hazards: {hazards}",
        $"Tactics: {CompactText(encounter.Summary ?? request.Tactics, 700)}",
        $"Treasure: {CompactText(request.TreasureNotes, 220)}",
        $"Rewards: {rewards}",
        $"Hooks: {hooks}",
        $"Notes: {CompactText(request.Notes, 300)}"
    }.Where(line => !line.EndsWith(": ", StringComparison.Ordinal)));
}

static string CompactList(IEnumerable<string>? values, int itemLimit = 8, int itemLength = 120)
{
    var items = values?
        .Select(value => CompactText(value, itemLength))
        .Where(value => !string.IsNullOrWhiteSpace(value))
        .Take(itemLimit)
        .ToArray() ?? [];
    return items.Length == 0 ? "" : string.Join("; ", items);
}

static string CompactJsonArray(IEnumerable<JsonElement>? values, int itemLimit = 8)
{
    var items = values?
        .Select(CompactJsonElement)
        .Where(value => !string.IsNullOrWhiteSpace(value))
        .Take(itemLimit)
        .ToArray() ?? [];
    return items.Length == 0 ? "" : string.Join("; ", items);
}

static string CompactJsonElement(JsonElement value)
{
    if (value.ValueKind == JsonValueKind.Object)
    {
        var fields = new[] { "name", "count", "role", "xp", "cr" }
            .Select(field => value.TryGetProperty(field, out var property) ? CompactJsonScalar(property) : "")
            .Where(part => !string.IsNullOrWhiteSpace(part))
            .ToArray();
        if (fields.Length > 0)
        {
            return CompactText(string.Join(" ", fields), 160);
        }
    }

    return CompactText(value.ToString(), 160);
}

static string CompactJsonScalar(JsonElement value) =>
    value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : value.ToString();

static string CompactText(string? value, int maxLength)
{
    if (string.IsNullOrWhiteSpace(value))
    {
        return "";
    }

    var compact = Regex.Replace(value.Trim(), @"\s+", " ");
    return compact.Length <= maxLength ? compact : compact[..maxLength].TrimEnd() + "...";
}

static async Task<List<T>> LoadMemoryRows<T>(NpgsqlDataSource db, string sql, Guid campaignId, string clientOwnerId, Func<NpgsqlDataReader, T> read)
{
    var rows = new List<T>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        rows.Add(read(reader));
    }
    return rows;
}

static bool MetadataClientOwnerMatches(JsonElement metadata, string clientOwnerId)
{
    return metadata.ValueKind == JsonValueKind.Object
        && metadata.TryGetProperty("clientOwnerId", out var owner)
        && owner.ValueKind == JsonValueKind.String
        && owner.GetString() == clientOwnerId;
}

static NpcDto ReadNpc(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2),
    reader.IsDBNull(3) ? null : reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    reader.IsDBNull(6) ? null : reader.GetGuid(6),
    JsonDocument.Parse(reader.GetString(7)).RootElement.Clone(),
    reader.GetDateTime(8), reader.GetDateTime(9));

static QuestDto ReadQuest(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetGuid(5),
    JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.GetDateTime(7), reader.GetDateTime(8));

static LocationDto ReadLocation(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2),
    reader.IsDBNull(3) ? null : reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetGuid(5),
    JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.GetDateTime(7), reader.GetDateTime(8));

static EncounterDto ReadEncounter(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1),
    reader.IsDBNull(2) ? null : reader.GetGuid(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.GetDateTime(7));

static EncounterPlanDto ReadEncounterPlan(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.IsDBNull(2) ? null : reader.GetGuid(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    reader.IsDBNull(6) ? null : reader.GetString(6),
    reader.IsDBNull(7) ? null : reader.GetString(7),
    reader.GetString(8),
    reader.IsDBNull(9) ? null : reader.GetString(9),
    reader.IsDBNull(10) ? null : reader.GetString(10),
    reader.IsDBNull(11) ? null : reader.GetString(11),
    JsonDocument.Parse(reader.GetString(12)).RootElement.Clone(),
    JsonDocument.Parse(reader.GetString(13)).RootElement.Clone(),
    reader.IsDBNull(14) ? null : reader.GetString(14),
    reader.IsDBNull(15) ? null : reader.GetString(15),
    JsonDocument.Parse(reader.GetString(16)).RootElement.Clone(),
    JsonDocument.Parse(reader.GetString(17)).RootElement.Clone(),
    reader.IsDBNull(18) ? null : reader.GetGuid(18),
    JsonDocument.Parse(reader.GetString(19)).RootElement.Clone(),
    reader.GetDateTime(20),
    reader.GetDateTime(21),
    reader.IsDBNull(22) ? null : reader.GetDateTime(22));

static EncounterDto ToMemoryEncounter(EncounterPlanDto encounter) => new(
    encounter.Id,
    encounter.CampaignId,
    encounter.SessionId,
    encounter.Title,
    encounter.Summary ?? encounter.Tactics,
    encounter.Outcome,
    encounter.Metadata,
    encounter.CreatedAt);

static async Task<List<EncounterPlanDto>> LoadEncounterPlans(Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, session_id, title, description, environment, objective, difficulty_target, status,
               summary, outcome, notes, monsters, hazards, treasure_notes, tactics, hooks, difficulty_estimate,
               active_combat_id, metadata, created_at, updated_at, archived_at
        FROM encounters
        WHERE campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        ORDER BY
          CASE status WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,
          updated_at DESC,
          created_at DESC,
          title
        """;

    var encounters = new List<EncounterPlanDto>();
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    while (await reader.ReadAsync())
    {
        encounters.Add(ReadEncounterPlan(reader));
    }
    return encounters;
}

static async Task<EncounterPlanDto?> LoadEncounterPlan(Guid encounterId, Guid campaignId, string clientOwnerId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT id, campaign_id, session_id, title, description, environment, objective, difficulty_target, status,
               summary, outcome, notes, monsters, hazards, treasure_notes, tactics, hooks, difficulty_estimate,
               active_combat_id, metadata, created_at, updated_at, archived_at
        FROM encounters
        WHERE id = @encounterId
          AND campaign_id = @campaignId
          AND client_owner_id = @clientOwnerId
          AND archived_at IS NULL
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("encounterId", encounterId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("clientOwnerId", clientOwnerId);
    await using var reader = await cmd.ExecuteReaderAsync();
    return await reader.ReadAsync() ? ReadEncounterPlan(reader) : null;
}

static MemoryEventDto ReadMemoryEvent(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1),
    reader.IsDBNull(2) ? null : reader.GetGuid(2),
    reader.GetString(3), reader.GetString(4),
    reader.IsDBNull(5) ? null : reader.GetString(5),
    JsonDocument.Parse(reader.GetString(6)).RootElement.Clone(),
    reader.GetDateTime(7));

static HookDto ReadHook(NpgsqlDataReader reader) => new(
    reader.GetGuid(0), reader.GetGuid(1),
    reader.IsDBNull(2) ? null : reader.GetGuid(2),
    reader.GetString(3),
    reader.IsDBNull(4) ? null : reader.GetString(4),
    reader.GetString(5),
    reader.IsDBNull(6) ? null : reader.GetString(6),
    reader.IsDBNull(7) ? null : reader.GetString(7),
    reader.IsDBNull(8) ? null : reader.GetString(8),
    JsonDocument.Parse(reader.GetString(9)).RootElement.Clone(),
    reader.GetDateTime(10),
    reader.GetDateTime(11));

static ContinuityRecordDto ReadContinuityRecord(NpgsqlDataReader reader) => new(
    reader.GetGuid(0),
    reader.GetGuid(1),
    reader.GetString(2),
    reader.GetString(3),
    reader.GetString(4),
    reader.GetString(5),
    reader.GetString(6),
    reader.IsDBNull(7) ? null : reader.GetString(7),
    reader.IsDBNull(8) ? null : reader.GetGuid(8),
    reader.IsDBNull(9) ? null : reader.GetString(9),
    reader.IsDBNull(10) ? null : reader.GetGuid(10),
    reader.GetString(11),
    reader.IsDBNull(12) ? null : reader.GetString(12),
    reader.IsDBNull(13) ? null : Convert.ToDouble(reader.GetDecimal(13)),
    reader.IsDBNull(14) ? [] : reader.GetFieldValue<string[]>(14),
    JsonDocument.Parse(reader.GetString(15)).RootElement.Clone(),
    reader.GetDateTime(16),
    reader.GetDateTime(17),
    reader.IsDBNull(18) ? null : reader.GetDateTime(18));

static async Task<Guid> CreateConversation(Guid campaignId, string firstMessage, NpgsqlDataSource db)
{
    const string sql = """
        INSERT INTO ai_conversations (campaign_id, title)
        VALUES (@campaignId, @title)
        RETURNING id
        """;
    var title = firstMessage.Length > 48 ? firstMessage[..48] : firstMessage;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    cmd.Parameters.AddWithValue("title", title);
    var id = await cmd.ExecuteScalarAsync();
    return (Guid)id!;
}

static async Task<bool> ConversationBelongsToCampaign(Guid conversationId, Guid campaignId, NpgsqlDataSource db)
{
    const string sql = """
        SELECT EXISTS (
          SELECT 1 FROM ai_conversations
          WHERE id = @conversationId AND campaign_id = @campaignId
        )
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("conversationId", conversationId);
    cmd.Parameters.AddWithValue("campaignId", campaignId);
    var result = await cmd.ExecuteScalarAsync();
    return result is bool value && value;
}

static async Task StoreMessage(Guid conversationId, string role, string? mode, string content, object metadata, NpgsqlDataSource db)
{
    const string sql = """
        INSERT INTO ai_messages (conversation_id, role, mode, content, metadata)
        VALUES (@conversationId, @role, @mode, @content, @metadata)
        """;
    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("conversationId", conversationId);
    cmd.Parameters.AddWithValue("role", role);
    cmd.Parameters.AddWithValue("mode", (object?)mode ?? DBNull.Value);
    cmd.Parameters.AddWithValue("content", content);
    cmd.Parameters.Add(new NpgsqlParameter("metadata", NpgsqlDbType.Jsonb)
    {
        Value = JsonSerializer.Serialize(metadata)
    });
    await cmd.ExecuteNonQueryAsync();
}

static async Task StoreToolCalls(Guid conversationId, JsonElement[] toolCalls, NpgsqlDataSource db)
{
    foreach (var toolCall in toolCalls)
    {
        var toolName = toolCall.TryGetProperty("toolName", out var nameElement)
            ? nameElement.GetString() ?? "unknown"
            : "unknown";
        var arguments = toolCall.TryGetProperty("arguments", out var argumentsElement)
            ? argumentsElement.Clone()
            : JsonDocument.Parse("{}").RootElement.Clone();
        JsonElement? result = toolCall.TryGetProperty("result", out var resultElement) && resultElement.ValueKind != JsonValueKind.Null
            ? resultElement.Clone()
            : null;
        var success = toolCall.TryGetProperty("success", out var successElement) && successElement.ValueKind == JsonValueKind.True;
        var error = toolCall.TryGetProperty("error", out var errorElement) && errorElement.ValueKind != JsonValueKind.Null
            ? errorElement.GetString()
            : null;

        await StoreToolCall(conversationId, toolName, arguments, result, success, error, db);
    }
}

static async Task StoreToolCall(Guid conversationId, string toolName, JsonElement arguments, JsonElement? result, bool success, string? error, NpgsqlDataSource db)
{
    const string sql = """
        INSERT INTO ai_tool_calls (conversation_id, tool_name, arguments, result, success, error)
        VALUES (@conversationId, @toolName, @arguments, @result, @success, @error)
        """;

    await using var cmd = db.CreateCommand(sql);
    cmd.Parameters.AddWithValue("conversationId", conversationId);
    cmd.Parameters.AddWithValue("toolName", toolName);
    cmd.Parameters.Add(new NpgsqlParameter("arguments", NpgsqlDbType.Jsonb) { Value = arguments.GetRawText() });
    cmd.Parameters.Add(new NpgsqlParameter("result", NpgsqlDbType.Jsonb)
    {
        Value = result.HasValue ? result.Value.GetRawText() : DBNull.Value
    });
    cmd.Parameters.AddWithValue("success", success);
    cmd.Parameters.AddWithValue("error", (object?)error ?? DBNull.Value);
await cmd.ExecuteNonQueryAsync();
}

static string FriendlyWorkerError(string prefix, string workerError)
{
    var detail = ExtractWorkerErrorDetail(workerError);
    var lower = detail.ToLowerInvariant();

    if (lower.Contains("temporarily overloaded") || lower.Contains("high demand") || lower.Contains("service unavailable"))
    {
        return "The AI is busy right now and could not finish. Please try again in a moment.";
    }

    if (lower.Contains("api key")
        || lower.Contains("api_key")
        || lower.Contains("ai service is not connected")
        || lower.Contains("vertex ai is not connected"))
    {
        return detail;
    }

    if (lower.Contains("rate-limit") || lower.Contains("rate limit") || lower.Contains("quota"))
    {
        return "The AI is getting too many requests right now. Please wait a moment, then try again.";
    }

    if (lower.Contains("embedding dimensions") || lower.Contains("database expects") || lower.Contains("pgvector schema"))
    {
        return "Campaign knowledge is not set up correctly. Ask the app admin to check the knowledge setup.";
    }

    if (prefix.Contains("session summary", StringComparison.OrdinalIgnoreCase))
    {
        return "DNDMind could not summarize that session just now. Please try again in a moment.";
    }

    if (prefix.Contains("knowledge setup", StringComparison.OrdinalIgnoreCase)
        || prefix.Contains("memory ingestion", StringComparison.OrdinalIgnoreCase))
    {
        return "DNDMind could not prepare that campaign knowledge just now. Please try again in a moment.";
    }

    if (prefix.Contains("tool", StringComparison.OrdinalIgnoreCase))
    {
        return "DNDMind could not complete that action just now. Please try again in a moment.";
    }

    return "DNDMind could not get an AI response just now. Please try again in a moment.";
}

static string ExtractWorkerErrorDetail(string workerError)
{
    if (string.IsNullOrWhiteSpace(workerError))
    {
        return "DNDMind could not get an AI response just now. Please try again in a moment.";
    }

    try
    {
        using var document = JsonDocument.Parse(workerError);
        var root = document.RootElement;
        if (root.ValueKind == JsonValueKind.Object)
        {
            if (root.TryGetProperty("detail", out var detailElement) && detailElement.ValueKind == JsonValueKind.String)
            {
                return detailElement.GetString() ?? workerError;
            }
            if (root.TryGetProperty("error", out var errorElement) && errorElement.ValueKind == JsonValueKind.String)
            {
                return errorElement.GetString() ?? workerError;
            }
        }
    }
    catch (JsonException)
    {
        // Framework-level worker errors may arrive as plain text.
    }

    return workerError.Trim();
}

public record CampaignDto(
    Guid Id,
    string Name,
    string? Description,
    string SystemTone,
    Guid? CurrentSessionId,
    DateTime? ArchivedAt,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record PartyCharacterDto(
    Guid Id,
    Guid CampaignId,
    string Name,
    string? PlayerName,
    string? Ancestry,
    string? ClassSummary,
    int Level,
    int? ArmorClass,
    int? MaxHp,
    int? CurrentHp,
    int? TempHp,
    int? InitiativeModifier,
    int? PassivePerception,
    int? PassiveInsight,
    int? PassiveInvestigation,
    string[] SavingThrowProficiencies,
    string[] SkillProficiencies,
    string[] Languages,
    string[] Senses,
    string? Speed,
    string? Spellcasting,
    JsonElement LimitedResources,
    string[] Conditions,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? Notes,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record PartyCharacterEventDto(
    Guid Id,
    Guid CampaignId,
    Guid CharacterId,
    string EventType,
    string? Title,
    string? Description,
    JsonElement? BeforeState,
    JsonElement? AfterState,
    Guid? SessionId,
    DateTime CreatedAt);

public record SessionDto(
    Guid Id,
    Guid CampaignId,
    int SessionNumber,
    string Title,
    string? RawNotes,
    string? Summary,
    string Status,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record ClearSessionMemoryResult(
    int DeletedMemoryEvents,
    int DeletedHooks,
    int DeletedNpcs,
    int DeletedQuests,
    int DeletedLocations,
    int DeletedEncounters,
    int DeletedMemoryDocuments);

public record CreateCampaignRequest(string Name, string? Description, string? SystemTone);
public record UpdateCampaignRequest(string? Name, string? Description, string? SystemTone);

public interface PartyCharacterWriteRequest
{
    string? PlayerName { get; }
    string? Ancestry { get; }
    string? ClassSummary { get; }
    int Level { get; }
    int? ArmorClass { get; }
    int? MaxHp { get; }
    int? CurrentHp { get; }
    int? TempHp { get; }
    int? InitiativeModifier { get; }
    int? PassivePerception { get; }
    int? PassiveInsight { get; }
    int? PassiveInvestigation { get; }
    string[]? SavingThrowProficiencies { get; }
    string[]? SkillProficiencies { get; }
    string[]? Languages { get; }
    string[]? Senses { get; }
    string? Speed { get; }
    string? Spellcasting { get; }
    JsonElement? LimitedResources { get; }
    string[]? Conditions { get; }
    int? DeathSaveSuccesses { get; }
    int? DeathSaveFailures { get; }
    string? Notes { get; }
    JsonElement? Metadata { get; }
}

public record CreatePartyCharacterRequest(
    string Name,
    string? PlayerName,
    string? Ancestry,
    string? ClassSummary,
    int Level,
    int? ArmorClass,
    int? MaxHp,
    int? CurrentHp,
    int? TempHp,
    int? InitiativeModifier,
    int? PassivePerception,
    int? PassiveInsight,
    int? PassiveInvestigation,
    string[]? SavingThrowProficiencies,
    string[]? SkillProficiencies,
    string[]? Languages,
    string[]? Senses,
    string? Speed,
    string? Spellcasting,
    JsonElement? LimitedResources,
    string[]? Conditions,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? Notes,
    JsonElement? Metadata) : PartyCharacterWriteRequest;

public record UpdatePartyCharacterRequest(
    string Name,
    string? PlayerName,
    string? Ancestry,
    string? ClassSummary,
    int Level,
    int? ArmorClass,
    int? MaxHp,
    int? CurrentHp,
    int? TempHp,
    int? InitiativeModifier,
    int? PassivePerception,
    int? PassiveInsight,
    int? PassiveInvestigation,
    string[]? SavingThrowProficiencies,
    string[]? SkillProficiencies,
    string[]? Languages,
    string[]? Senses,
    string? Speed,
    string? Spellcasting,
    JsonElement? LimitedResources,
    string[]? Conditions,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? Notes,
    JsonElement? Metadata) : PartyCharacterWriteRequest;

public record UpdatePartyHpRequest(int? CurrentHp, int? TempHp, string[]? Conditions, string? Note);
public record UpdatePartyLevelRequest(int Level, string? Note);
public record CreatePartyEventRequest(string EventType, string? Title, string? Description, Guid? SessionId);

public record UpsertSessionRequest(
    int SessionNumber,
    string? Title,
    string? RawNotes,
    string? Summary,
    string? Status);

public record ChatContext(bool UseRules, bool UseCampaignMemory, bool UsePartyInfo, bool UseHomebrew);

public record DocumentDto(
    Guid Id,
    Guid? CampaignId,
    string SourceType,
    string Title,
    string? OriginalFilename,
    string? Content,
    JsonElement Metadata,
    DateTime CreatedAt,
    int ChunkCount);

public record UploadDocumentRequest(
    string Title,
    string Content,
    string? SourceType,
    string? OriginalFilename,
    JsonElement? Metadata);

public record PreparedUploadDocument(
    string Title,
    string Content,
    string SourceType,
    string? OriginalFilename);

public record CampaignMemoryDto(
    IReadOnlyList<NpcDto> Npcs,
    IReadOnlyList<QuestDto> Quests,
    IReadOnlyList<LocationDto> Locations,
    IReadOnlyList<EncounterDto> Encounters,
    IReadOnlyList<MemoryEventDto> Events,
    IReadOnlyList<HookDto> Hooks);

public record NpcDto(
    Guid Id,
    Guid CampaignId,
    string Name,
    string? Role,
    string? Description,
    string? Disposition,
    Guid? LastSeenSessionId,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record QuestDto(
    Guid Id,
    Guid CampaignId,
    string Title,
    string Status,
    string? Description,
    Guid? LastSeenSessionId,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record LocationDto(
    Guid Id,
    Guid CampaignId,
    string Name,
    string? Description,
    string? LocationType,
    Guid? LastSeenSessionId,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record EncounterDto(
    Guid Id,
    Guid CampaignId,
    Guid? SessionId,
    string Title,
    string? Summary,
    string? Outcome,
    JsonElement Metadata,
    DateTime CreatedAt);

public record EncounterPlanDto(
    Guid Id,
    Guid CampaignId,
    Guid? SessionId,
    string Title,
    string? Description,
    string? Environment,
    string? Objective,
    string? DifficultyTarget,
    string Status,
    string? Summary,
    string? Outcome,
    string? Notes,
    JsonElement Monsters,
    JsonElement Hazards,
    string? TreasureNotes,
    string? Tactics,
    JsonElement Hooks,
    JsonElement DifficultyEstimate,
    Guid? ActiveCombatId,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    DateTime? ArchivedAt);

public record CombatDto(
    Guid Id,
    Guid CampaignId,
    Guid? SessionId,
    string Name,
    int RoundNumber,
    int CurrentTurnIndex,
    Guid? CurrentCombatantId,
    JsonElement Metadata,
    DateTime StartedAt,
    DateTime? EndedAt,
    DateTime UpdatedAt,
    IReadOnlyList<CombatantDto> Combatants);

public record CombatantDto(
    Guid Id,
    Guid CombatId,
    string CombatantType,
    string Name,
    int? Initiative,
    int TurnOrder,
    int? HpCurrent,
    int? HpMax,
    int? TempHp,
    int? ArmorClass,
    IReadOnlyList<CombatConditionDto> Conditions,
    bool Concentrating,
    string? ConcentrationEffect,
    string ConcentrationStatus,
    DateTime? ConcentrationEndedAt,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? DeathSaveState,
    string? Notes,
    string? SourceType,
    Guid? SourceId,
    JsonElement SourceMetadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record CombatConditionDto(
    string Slug,
    string Name,
    string? Ruleset,
    string? Version,
    string? Duration,
    string? SaveAbility,
    int? SaveDc,
    string? Notes);

public record MemoryEventDto(
    Guid Id,
    Guid CampaignId,
    Guid? SessionId,
    string EventType,
    string Title,
    string? Description,
    JsonElement Metadata,
    DateTime CreatedAt);

public record HookDto(
    Guid Id,
    Guid CampaignId,
    Guid? SessionId,
    string Title,
    string? Description,
    string Status,
    string? Resolution,
    string? RelatedEntityType,
    string? RelatedEntityName,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record ContinuityRecordDto(
    Guid Id,
    Guid CampaignId,
    string ClientOwnerId,
    string Type,
    string Title,
    string Body,
    string Status,
    string? OccurredAtText,
    Guid? SessionId,
    string? RelatedEntityType,
    Guid? RelatedEntityId,
    string SourceType,
    string? SourceRef,
    double? Confidence,
    string[] Tags,
    JsonElement Metadata,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    DateTime? ArchivedAt);

public record SaveContinuityRecordRequest(
    string Type,
    string Title,
    string Body,
    string? Status,
    string? OccurredAtText,
    Guid? SessionId,
    string? RelatedEntityType,
    Guid? RelatedEntityId,
    string? SourceType,
    string? SourceRef,
    double? Confidence,
    string[]? Tags,
    JsonElement? Metadata);

public record ResolveContinuityRecordRequest(string? Note);

public record ContinuityCheckRequest(string? Text, Guid[]? RecordIds);

public record ContinuityCheckResponse(string Text, IReadOnlyList<ContinuityWarningDto> Warnings);

public record ContinuityWarningDto(
    string Severity,
    string Reason,
    string[] MatchedTerms,
    string[] MatchedDates,
    ContinuityRecordDto? Record);

public record ChatRequest(
    Guid CampaignId,
    Guid? ConversationId,
    Guid? SessionId,
    string Message,
    string Mode,
    ChatContext Context);

public record PromptSuggestionRequest(
    Guid CampaignId,
    Guid? SessionId,
    string Mode,
    string? CurrentInput);

public record PromptSuggestionResponse(
    string Prompt,
    string Mode,
    string? ResolvedMode,
    string? Reason);

public record ImageGenerationRequest(
    Guid CampaignId,
    Guid? ConversationId,
    string StructuredOutputType,
    JsonElement StructuredOutputData,
    string? StylePreset);

public record ImageGenerationResponse(
    string? ImageUrl,
    string? ImageData,
    string ImagePrompt,
    string Provider,
    string Model,
    string Status,
    string? Error,
    DateTimeOffset? ImageGeneratedAt,
    string? ImageStylePreset);

public record ToolExecuteRequest(
    Guid? CampaignId,
    Guid? ConversationId,
    string ToolName,
    JsonElement Arguments);

public record ToolExecuteResponse(
    string ToolName,
    JsonElement Arguments,
    JsonElement? Result,
    bool Success,
    string? Error);

public record SaveNpcRequest(
    string Name,
    string? Role,
    string? RaceOrSpecies,
    string? Description,
    string? Personality,
    string? Motivation,
    string? Secret,
    string? RelationshipToParty,
    string? QuestHook,
    SaveImageMetadata? Image);

public record SaveQuestRequest(
    string Title,
    string? Description,
    string? Status,
    string[]? RelatedNpcs,
    string[]? Objectives,
    string? Reward,
    string[]? UnresolvedHooks);

public record SaveLocationRequest(
    string Name,
    string? Type,
    string? Description,
    string? DangerLevel,
    string[]? Secrets,
    string[]? NotableNpcs,
    string[]? QuestHooks);

public record SaveMemoryEventRequest(
    string? EventType,
    string Title,
    string? Description,
    Guid? SessionId,
    string? RelatedEntityType,
    string? RelatedEntityName);

public record SaveHookRequest(
    string Title,
    string? Description,
    string? Status,
    string? Resolution,
    Guid? SessionId,
    string? RelatedEntityType,
    string? RelatedEntityName);

public record UpdateHookRequest(
    string? Title,
    string? Description,
    string? Status,
    string? Resolution,
    Guid? SessionId,
    string? RelatedEntityType,
    string? RelatedEntityName);

public record ResolveHookRequest(string? Resolution);

public record SaveEncounterRequest(
    string? Title,
    string? Name,
    string? Description,
    string? Difficulty,
    string? DifficultyTarget,
    string? Environment,
    string? Objective,
    JsonElement[]? Monsters,
    string? Tactics,
    JsonElement[]? Hazards,
    string? Notes,
    string? TreasureNotes,
    JsonElement? ScalingOptions,
    string[]? Rewards,
    string[]? CampaignHooks,
    string[]? Hooks,
    string? Status,
    Guid? SessionId,
    JsonElement? Metadata,
    SaveImageMetadata? Image);

public record StartCombatRequest(Guid? SessionId, string? Name);
public record StartEncounterCombatRequest(Guid? SessionId, bool? IncludeParty);

public record EncounterCombatantSeed(
    string CombatantType,
    string Name,
    int? Initiative,
    int? HpCurrent,
    int? HpMax,
    int? TempHp,
    int? ArmorClass,
    string[] Conditions,
    bool Concentrating,
    string? ConcentrationEffect,
    string? ConcentrationStatus,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? DeathSaveState,
    string? Notes,
    string? SourceType,
    Guid? SourceId,
    object SourceMetadata);

public interface CombatantWriteRequest
{
    string Name { get; }
    string? CombatantType { get; }
    int? Initiative { get; }
    int? HpCurrent { get; }
    int? HpMax { get; }
    int? TempHp { get; }
    int? ArmorClass { get; }
    JsonElement? Conditions { get; }
    bool? Concentrating { get; }
    string? ConcentrationEffect { get; }
    string? ConcentrationStatus { get; }
    int? DeathSaveSuccesses { get; }
    int? DeathSaveFailures { get; }
    string? DeathSaveState { get; }
    string? Notes { get; }
    string? SourceType { get; }
    Guid? SourceId { get; }
    JsonElement? SourceMetadata { get; }
}

public record SaveCombatantRequest(
    string Name,
    string? CombatantType,
    int? Initiative,
    int? HpCurrent,
    int? HpMax,
    int? TempHp,
    int? ArmorClass,
    JsonElement? Conditions,
    bool? Concentrating,
    string? ConcentrationEffect,
    string? ConcentrationStatus,
    int? DeathSaveSuccesses,
    int? DeathSaveFailures,
    string? DeathSaveState,
    string? Notes,
    string? SourceType,
    Guid? SourceId,
    JsonElement? SourceMetadata) : CombatantWriteRequest;

public record SaveImageMetadata(
    string? ImageUrl,
    string? ImagePrompt,
    string? ImageProvider,
    string? ImageModel,
    DateTimeOffset? ImageGeneratedAt,
    string? ImageStylePreset);

public record AiWorkerChatRequest(
    Guid CampaignId,
    Guid ConversationId,
    string Message,
    string Mode,
    string ClientOwnerId,
    ChatContext Context,
    CampaignDto Campaign,
    IReadOnlyList<PartyCharacterDto> Party,
    SessionDto? Session,
    CombatDto? ActiveCombat,
    IReadOnlyList<ContinuityRecordDto> Continuity);

public record AiWorkerPromptSuggestionRequest(
    Guid CampaignId,
    Guid? SessionId,
    string Mode,
    string? CurrentInput,
    string ClientOwnerId,
    CampaignDto Campaign,
    IReadOnlyList<PartyCharacterDto> Party,
    SessionDto? Session,
    CampaignMemoryDto Memory);

public record CampaignRecapRequest(
    Guid? SessionId,
    string? ActiveSessionTitle,
    string? ActiveSessionRawNotes,
    string? ActiveSessionSummary);

public record AiWorkerCampaignRecapRequest(
    Guid CampaignId,
    string CampaignName,
    string ClientOwnerId,
    string? ActiveSessionTitle,
    string? ActiveSessionRawNotes,
    string? ActiveSessionSummary);

public record AiWorkerImageGenerationRequest(
    Guid CampaignId,
    Guid? ConversationId,
    string StructuredOutputType,
    JsonElement StructuredOutputData,
    string StylePreset,
    string ClientOwnerId);

public record AiWorkerIngestDocumentRequest(
    Guid DocumentId,
    Guid? CampaignId,
    string SourceType,
    string Title,
    string Content,
    JsonElement Metadata,
    string? ClientOwnerId);

public record AiWorkerToolExecuteRequest(
    Guid? CampaignId,
    Guid? ConversationId,
    string ToolName,
    JsonElement Arguments,
    string ClientOwnerId);

public record AiWorkerSummarizeSessionRequest(
    Guid CampaignId,
    Guid SessionId,
    int SessionNumber,
    string Title,
    string RawNotes);

public record IngestDocumentResponse(
    Guid DocumentId,
    int ChunkCount,
    string EmbeddingModel,
    bool MockEmbeddings);

public record RulesIngestRequest(
    string? ImportPath,
    string? Ruleset,
    string? Version,
    string? Title,
    string? LicenseName,
    string? LicenseUrl,
    string? SourceUrl);

public record RulesIngestResponse(
    Guid SourceId,
    string Ruleset,
    string Version,
    int DocumentCount,
    int ChunkCount,
    int ChangedDocumentCount,
    int EntityCount,
    int MonsterCount,
    string EmbeddingModel,
    bool MockEmbeddings);

public record RulesEntityDto(
    Guid Id,
    Guid SourceId,
    string Ruleset,
    string Version,
    string EntityType,
    string Name,
    string Slug,
    string Summary,
    string Body,
    string? SourcePath,
    string? SourceHeading,
    Guid? SourceChunkId,
    JsonElement Metadata,
    RulesEntityCitationDto Citation,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record RulesEntityCitationDto(
    string Source,
    string Title,
    string? Heading,
    string? ChunkId,
    string? DocumentId,
    string Ruleset,
    string Version,
    string? Category,
    string? Path,
    string? LicenseName,
    string? LicenseUrl,
    string? SourceUrl,
    string Snippet,
    string CitationType);

public record MonsterSearchQuery(
    string? Q,
    string? ChallengeRatingMin,
    string? ChallengeRatingMax,
    string? Type,
    string? Size,
    string? Ruleset,
    string? Version);

public record RulesMonsterDto(
    Guid Id,
    Guid SourceId,
    string Ruleset,
    string Version,
    string Slug,
    string Name,
    string? Size,
    string? Type,
    string? Subtype,
    string? Alignment,
    int? ArmorClass,
    int? HitPoints,
    string? HitDice,
    JsonElement Speed,
    JsonElement AbilityScores,
    JsonElement SavingThrows,
    JsonElement Skills,
    JsonElement DamageVulnerabilities,
    JsonElement DamageResistances,
    JsonElement DamageImmunities,
    JsonElement ConditionImmunities,
    JsonElement Senses,
    string? Languages,
    string? ChallengeRating,
    int? Xp,
    int? ProficiencyBonus,
    JsonElement Traits,
    JsonElement Actions,
    JsonElement Reactions,
    JsonElement LegendaryActions,
    string? SourcePath,
    Guid? SourceChunkId,
    JsonElement Metadata,
    RulesMonsterCitationDto Citation,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record RulesMonsterCitationDto(
    string Source,
    string Title,
    string? Heading,
    string? ChunkId,
    string? DocumentId,
    string Ruleset,
    string Version,
    string? Category,
    string? Path,
    string? LicenseName,
    string? LicenseUrl,
    string? SourceUrl,
    string Snippet,
    string CitationType = "rules_monster");

public record AddMonsterToEncounterRequest(
    string MonsterSlug,
    string? Ruleset,
    string? Version,
    int? Quantity,
    int? HpOverride,
    string? Notes);

public record AddMonsterToCombatRequest(
    string MonsterSlug,
    string? Ruleset,
    string? Version,
    int? Quantity,
    int? HpOverride,
    int? Initiative,
    string? Notes);

public record RulesSearchRequest(
    string Query,
    string? Ruleset,
    string? Version,
    int? Limit);

public record RulesSearchResponse(
    string Query,
    string Ruleset,
    string? Version,
    IReadOnlyList<RulesSearchMatch> Matches);

public record RulesSearchMatch(
    Guid ChunkId,
    Guid DocumentId,
    string Title,
    string? Category,
    string? Heading,
    string Excerpt,
    string Ruleset,
    string Version,
    string Path,
    double? Score,
    JsonElement Citation);

public record CampaignRecapResponse(
    string Recap,
    JsonElement[] Citations);

public record SessionSummaryResponse(
    string Summary,
    string[] ImportantEvents,
    ExtractedNpcDto[] Npcs,
    ExtractedLocationDto[] Locations,
    ExtractedQuestDto[] Quests,
    ExtractedEncounterDto[] Encounters,
    string[] Items,
    string[] UnresolvedHooks);

public record ExtractedNpcDto(string Name, string? Role, string? Description, string? Disposition);
public record ExtractedLocationDto(string Name, string? LocationType, string? Description);
public record ExtractedQuestDto(string Title, string Status, string? Description);
public record ExtractedEncounterDto(string Title, string? Summary, string? Outcome);

public record ChatResponse(
    Guid ConversationId,
    string Answer,
    string Mode,
    JsonElement[] Citations,
    JsonElement[] ToolCalls,
    JsonElement? StructuredOutput,
    JsonElement[] SuggestedActions);

public static class DocumentUploadRules
{
    public const int MaxUploadBytes = 2 * 1024 * 1024;
    public const int MaxFilenameLength = 180;
    public static readonly string[] AllowedExtensions = [".txt", ".md"];
    public static readonly string[] AllowedSourceTypes = ["rules", "homebrew"];
}

public interface ICurrentClientService
{
    bool TryGetClientId(out string clientId, out string error);
}

public sealed class CurrentClientService(IHttpContextAccessor httpContextAccessor) : ICurrentClientService
{
    private static readonly Regex SafeClientIdPattern = new("^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$", RegexOptions.Compiled);
    private const string HeaderName = "X-Dndmind-Client-Id";

    public bool TryGetClientId(out string clientId, out string error)
    {
        clientId = string.Empty;
        error = string.Empty;

        var request = httpContextAccessor.HttpContext?.Request;
        if (request is null || !request.Headers.TryGetValue(HeaderName, out var values))
        {
            error = $"{HeaderName} header is required.";
            return false;
        }

        var value = values.FirstOrDefault()?.Trim();
        if (string.IsNullOrWhiteSpace(value))
        {
            error = $"{HeaderName} header is required.";
            return false;
        }

        if (!SafeClientIdPattern.IsMatch(value))
        {
            error = $"{HeaderName} must be a safe local profile id.";
            return false;
        }

        clientId = value;
        return true;
    }
}

public sealed class CloudRunIdentityTokenHandler(IConfiguration configuration) : DelegatingHandler
{
    private static readonly HttpClient MetadataClient = new();
    private static readonly SemaphoreSlim TokenLock = new(1, 1);
    private static string? CachedToken;
    private static DateTimeOffset CachedTokenExpiresAt = DateTimeOffset.MinValue;

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (IsEnabled())
        {
            var audience = configuration["AI_WORKER_AUTH_AUDIENCE"] ?? configuration["AI_WORKER_URL"];
            if (string.IsNullOrWhiteSpace(audience))
            {
                throw new InvalidOperationException("AI_WORKER_AUTH_AUDIENCE or AI_WORKER_URL is required when AI_WORKER_AUTH_ENABLED=true.");
            }

            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await GetIdentityToken(audience.Trim(), cancellationToken));
        }

        return await base.SendAsync(request, cancellationToken);
    }

    private bool IsEnabled()
    {
        return string.Equals(configuration["AI_WORKER_AUTH_ENABLED"], "true", StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<string> GetIdentityToken(string audience, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        if (!string.IsNullOrWhiteSpace(CachedToken) && CachedTokenExpiresAt > now.AddMinutes(5))
        {
            return CachedToken;
        }

        await TokenLock.WaitAsync(cancellationToken);
        try
        {
            now = DateTimeOffset.UtcNow;
            if (!string.IsNullOrWhiteSpace(CachedToken) && CachedTokenExpiresAt > now.AddMinutes(5))
            {
                return CachedToken;
            }

            using var request = new HttpRequestMessage(
                HttpMethod.Get,
                $"http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience={Uri.EscapeDataString(audience)}");
            request.Headers.Add("Metadata-Flavor", "Google");

            using var token = await MetadataClient.SendAsync(request, cancellationToken);
            token.EnsureSuccessStatusCode();
            CachedToken = (await token.Content.ReadAsStringAsync(cancellationToken)).Trim();
            CachedTokenExpiresAt = now.AddMinutes(50);
            return CachedToken;
        }
        finally
        {
            TokenLock.Release();
        }
    }
}

public static class DeploymentConfig
{
    public static string[] ReadCsv(string? value)
    {
        return string.IsNullOrWhiteSpace(value)
            ? []
            : value.Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    }
}
