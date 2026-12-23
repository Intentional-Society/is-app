"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Tab, TabBar } from "@/components/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import type { AdminProgram, MixerProgram } from "@/lib/api-types";
import { currentPeriod, MIXER_CADENCES, MIXER_MONTHS, type MixerCadence } from "@/lib/mixer";
import { readJson } from "@/lib/read-json";

import { Badge, SECTION_HEADING, Select } from "./fields";
import { MixerFairness } from "./mixer-fairness";
import { MixerLookup } from "./mixer-lookup";
import { fetchMixerPrograms, MIXER_ERRORS, MIXER_PROGRAMS_KEY } from "./queries";

const TABS = [
  { key: "rounds", label: "Rounds" },
  { key: "lookup", label: "Lookup" },
  { key: "fairness", label: "Fairness" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

// The sheet's period choices. "Other" opens a text box for anything else,
// such as a date.
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const OTHER_PERIOD = "other";
const GROUP_SIZES = Array.from({ length: 11 }, (_, i) => i + 2);
const CADENCE_LABELS: Record<MixerCadence, string> = { monthly: "Monthly", quarterly: "Quarterly" };

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// The mixer home (docs/design-mixer.md): rounds per program, a lookup of who
// has met, and the fairness list.
export function MixerAdmin() {
  const [tab, setTab] = useState<TabKey>("rounds");
  const programsQuery = useQuery({ queryKey: MIXER_PROGRAMS_KEY, queryFn: fetchMixerPrograms });
  const programs = programsQuery.data ?? [];

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <TabBar ariaLabel="Mixer sections">
        {TABS.map((t) => (
          <Tab key={t.key} active={tab === t.key} onClick={() => setTab(t.key)}>
            {t.label}
          </Tab>
        ))}
      </TabBar>

      {programsQuery.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : programsQuery.isError ? (
        <ErrorText>Couldn't load the mixer programs.</ErrorText>
      ) : tab === "rounds" ? (
        <RoundsPanel programs={programs} />
      ) : tab === "lookup" ? (
        <MixerLookup programs={programs} />
      ) : (
        <MixerFairness programs={programs} />
      )}
    </div>
  );
}

function RoundsPanel({ programs }: { programs: MixerProgram[] }) {
  // The top box adds a round, the everyday job, or sets up another program.
  // With no mixer program yet, setting one up is the only thing to do.
  const [addingProgram, setAddingProgram] = useState(false);
  const showProgramForm = addingProgram || programs.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={SECTION_HEADING}>{showProgramForm ? "Add a mixer program" : "Add a new mixer round"}</h2>
          {programs.length > 0 && (
            <button
              type="button"
              className="text-sm text-muted-foreground underline hover:no-underline"
              onClick={() => setAddingProgram(!addingProgram)}
            >
              {addingProgram ? "Back to new round" : "Add a mixer program"}
            </button>
          )}
        </div>
        {showProgramForm ? (
          <AddMixerProgram mixerIds={programs.map((p) => p.id)} onAdded={() => setAddingProgram(false)} />
        ) : (
          <NewRound programs={programs} />
        )}
      </section>
      {programs.map((program) => (
        <ProgramRounds key={program.id} program={program} />
      ))}
    </div>
  );
}

// Starts a draft round for one of the mixer programs.
function NewRound({ programs }: { programs: MixerProgram[] }) {
  const router = useRouter();
  const [programId, setProgramId] = useState(programs[0].id);
  // Starts on the period the program is due for: this month or this quarter.
  const duePeriod = (id: string) => currentPeriod(programs.find((p) => p.id === id)?.cadence ?? null, new Date());
  const [periodChoice, setPeriodChoice] = useState(() => duePeriod(programs[0].id));
  const [customPeriod, setCustomPeriod] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [error, setError] = useState<string | null>(null);
  const period = (periodChoice === OTHER_PERIOD ? customPeriod : periodChoice).trim();

  const createMutation = useMutation({
    mutationFn: async () =>
      readJson(
        await apiClient.api.admin.mixer.rounds.$post({ json: { programId, period, year: Number(year) } }),
        "Couldn't create the round.",
        MIXER_ERRORS,
      ),
    onSuccess: ({ id }) => router.push(`/admin/mixer/rounds/${id}`),
    onError: (err) => setError(err.message),
  });

  return (
    <>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          createMutation.mutate();
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-round-program">Program</Label>
          <Select
            id="new-round-program"
            value={programId}
            onChange={(e) => {
              setProgramId(e.target.value);
              setPeriodChoice(duePeriod(e.target.value));
            }}
          >
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-round-period">Period</Label>
          <Select id="new-round-period" value={periodChoice} onChange={(e) => setPeriodChoice(e.target.value)}>
            <optgroup label="Quarter">
              {QUARTERS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </optgroup>
            <optgroup label="Month">
              {MIXER_MONTHS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </optgroup>
            <option value={OTHER_PERIOD}>Other…</option>
          </Select>
        </div>
        {periodChoice === OTHER_PERIOD && (
          <Input
            aria-label="Other period"
            value={customPeriod}
            onChange={(e) => setCustomPeriod(e.target.value)}
            placeholder="12 Jul"
            className="w-28"
          />
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-round-year">Year</Label>
          <Input
            id="new-round-year"
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="w-24"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={createMutation.isPending || !period || !year}>
          {createMutation.isPending ? "Adding…" : "Add round"}
        </Button>
      </form>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

function ProgramRounds({ program }: { program: MixerProgram }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  // A setting saves as soon as it is picked.
  const settingsMutation = useMutation({
    mutationFn: async (change: { defaultGroupSize?: number; cadence?: MixerCadence | null }) =>
      readJson(
        await apiClient.api.admin.mixer.programs[":id"].$put({
          param: { id: program.id },
          json: { defaultGroupSize: program.defaultGroupSize, cadence: program.cadence, ...change },
        }),
        "Couldn't save the setting.",
      ),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: MIXER_PROGRAMS_KEY });
    },
    onError: (err) => setError(err.message),
  });

  const sizeId = `size-${program.id}`;
  const cadenceId = `cadence-${program.id}`;

  return (
    <section className="flex flex-col gap-3 rounded border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={SECTION_HEADING}>{program.name}</h2>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <label htmlFor={sizeId}>Groups of</label>
          <Select
            id={sizeId}
            value={program.defaultGroupSize}
            disabled={settingsMutation.isPending}
            onChange={(e) => settingsMutation.mutate({ defaultGroupSize: Number(e.target.value) })}
          >
            {GROUP_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
          <label htmlFor={cadenceId}>Runs</label>
          <CadenceSelect
            id={cadenceId}
            value={program.cadence}
            disabled={settingsMutation.isPending}
            onChange={(cadence) => settingsMutation.mutate({ cadence })}
          />
        </div>
      </div>
      <ErrorText>{error}</ErrorText>

      {program.rounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rounds yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border border-t border-border text-sm">
          {program.rounds.map((round) => (
            <li key={round.id}>
              <Link
                href={`/admin/mixer/rounds/${round.id}`}
                className="flex items-center justify-between gap-2 py-2 hover:bg-muted/50"
              >
                <span className="font-medium">
                  {round.period} {round.year}
                </span>
                {round.committedAt ? (
                  <span className="text-muted-foreground">Committed {formatDay(round.committedAt)}</span>
                ) : (
                  <Badge>Draft</Badge>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CadenceSelect({
  value,
  onChange,
  ...props
}: {
  id: string;
  value: MixerCadence | null;
  disabled?: boolean;
  onChange: (cadence: MixerCadence | null) => void;
}) {
  return (
    <Select
      value={value ?? ""}
      onChange={(e) => onChange(MIXER_CADENCES.find((cadence) => cadence === e.target.value) ?? null)}
      {...props}
    >
      <option value="">Not set</option>
      {MIXER_CADENCES.map((cadence) => (
        <option key={cadence} value={cadence}>
          {CADENCE_LABELS[cadence]}
        </option>
      ))}
    </Select>
  );
}

const fetchAllPrograms = async (): Promise<AdminProgram[]> =>
  (await readJson(await apiClient.api.admin.programs.$get(), "Couldn't load programs.")).programs;

// Turns an existing program into a mixer by giving it its settings.
function AddMixerProgram({ mixerIds, onAdded }: { mixerIds: string[]; onAdded: () => void }) {
  const queryClient = useQueryClient();
  const [programId, setProgramId] = useState("");
  const [groupSize, setGroupSize] = useState(2);
  const [cadence, setCadence] = useState<MixerCadence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const programsQuery = useQuery({ queryKey: ["admin", "programs"], queryFn: fetchAllPrograms });
  const candidates = (programsQuery.data ?? []).filter((p) => !mixerIds.includes(p.id));

  const addMutation = useMutation({
    mutationFn: async () =>
      readJson(
        await apiClient.api.admin.mixer.programs[":id"].$put({
          param: { id: programId },
          json: { defaultGroupSize: groupSize, cadence },
        }),
        "Couldn't add the program.",
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MIXER_PROGRAMS_KEY });
      onAdded();
    },
    onError: (err) => setError(err.message),
  });

  return (
    <>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          addMutation.mutate();
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="mixer-add-program">Program</Label>
          <Select id="mixer-add-program" value={programId} onChange={(e) => setProgramId(e.target.value)}>
            <option value="">Choose…</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="mixer-add-size">Groups of</Label>
          <Select id="mixer-add-size" value={groupSize} onChange={(e) => setGroupSize(Number(e.target.value))}>
            {GROUP_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="mixer-add-cadence">Runs</Label>
          <CadenceSelect id="mixer-add-cadence" value={cadence} onChange={setCadence} />
        </div>
        <Button type="submit" variant="secondary" disabled={addMutation.isPending || !programId}>
          {addMutation.isPending ? "Adding…" : "Add program"}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        Not in the list? Create it under{" "}
        <Link href="/admin/programs" className="underline hover:no-underline">
          Admin programs
        </Link>{" "}
        first.
      </p>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
