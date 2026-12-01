import { useState, type ReactNode } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Chip,
  ChipGroup,
  Field,
  Heading,
  Icon,
  ProgressBar,
  Select,
  Skeleton,
  Spinner,
  Text,
  TextArea,
  TextInput,
  type ButtonVariant,
} from "../ui";

const VARIANTS: ButtonVariant[] = [
  "primary",
  "secondary",
  "outline",
  "ghost",
  "danger",
  "danger-outline",
];

const COLORS = [
  ["--color-bg-dark", "page, inputs"],
  ["--color-bg-card", "cards, header"],
  ["--color-surface-2", "inner cards"],
  ["--color-surface-3", "hover, tracks"],
  ["--color-primary", "lines, icons, focus fills"],
  ["--color-primary-text", "text and links"],
  ["--color-accent", "button fill"],
  ["--color-success", "success"],
  ["--color-warning", "warning"],
  ["--color-danger", "danger icons"],
  ["--color-danger-text", "danger text"],
] as const;

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "var(--space-md)" }}>
      <Heading level={2}>{title}</Heading>
      {children}
    </section>
  );
}

function Row({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div
      style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-md)", alignItems: "center" }}
    >
      {children}
    </div>
  );
}

/** One page that shows every catalog component in all variants and states. Used for review and as a visual reference. */
export function CatalogPage() {
  const [source, setSource] = useState("radio");
  const [name, setName] = useState("");
  return (
    <main
      style={{
        maxWidth: "var(--page-max)",
        margin: "0 auto",
        padding: "var(--space-lg)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-xl)",
        color: "var(--color-text-primary)",
      }}
    >
      <Heading level={1}>Component catalog</Heading>
      <Text look="small">
        Every pattern exists once, in src/ui. Colours and sizes come from tokens.css. Rules and
        usage: docs/COMPONENT_CATALOG.md.
      </Text>

      <Section title="Colour tokens">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
            gap: "var(--space-sm)",
          }}
        >
          {COLORS.map(([token, role]) => (
            <Card
              key={token}
              style={{ display: "flex", flexDirection: "column", gap: "var(--space-xs)" }}
            >
              <span
                aria-hidden="true"
                style={{
                  height: 32,
                  borderRadius: "var(--border-radius-sm)",
                  background: `var(${token})`,
                  border: "1px solid var(--color-border)",
                }}
              />
              <Text look="mono" as="span">
                {token}
              </Text>
              <Text look="small" as="span">
                {role}
              </Text>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Button">
        <Row>
          {VARIANTS.map((v) => (
            <Button key={v} variant={v}>
              {v}
            </Button>
          ))}
        </Row>
        <Row>
          <Button size="sm">Small</Button>
          <Button icon={Icon.Save(18)}>With icon</Button>
          <Button iconOnly variant="outline" aria-label="Delete" icon={Icon.Trash(18)} />
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
        </Row>
      </Section>

      <Section title="Alert">
        <Alert variant="info" title="Information">
          A neutral hint. Role status.
        </Alert>
        <Alert variant="success" title="Backup created">
          The settings of both speakers were saved.
        </Alert>
        <Alert variant="warning" title="Speaker is on battery saver">
          Discovery can take longer than usual.
        </Alert>
        <Alert
          variant="error"
          title="Connection failed"
          onClose={() => undefined}
          closeLabel="Close"
        >
          Check that the speaker is on the same network. Role alert.
        </Alert>
      </Section>

      <Section title="Badge and Chip">
        <Row>
          <Badge>Neutral</Badge>
          <Badge variant="success" icon={Icon.CircleCheck(14)}>
            Configured
          </Badge>
          <Badge variant="warning" icon={Icon.Alert(14)}>
            Outdated
          </Badge>
          <Badge variant="danger" icon={Icon.CircleX(14)}>
            Failed
          </Badge>
          <Badge variant="info" size="small">
            Small
          </Badge>
          <Badge variant="success" iconOnly icon={Icon.CircleCheck(16)} label="Configured" />
        </Row>
        <ChipGroup label="Source">
          {["radio", "bluetooth", "aux"].map((s) => (
            <Chip key={s} pressed={source === s} onClick={() => setSource(s)}>
              {s}
            </Chip>
          ))}
        </ChipGroup>
      </Section>

      <Section title="Form fields">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "var(--space-md)",
          }}
        >
          <Field label="Speaker name" hint="Shown in the device list">
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Kitchen"
            />
          </Field>
          <Field label="Speaker address" error="Enter a full address such as 192.168.1.20.">
            <TextInput defaultValue="192.168.1" />
          </Field>
          <Field label="Mode">
            <Select defaultValue="a">
              <option value="a">Option A</option>
              <option value="b">Option B</option>
            </Select>
          </Field>
          <Field label="Notes">
            <TextArea defaultValue="Free text" />
          </Field>
        </div>
      </Section>

      <Section title="Feedback">
        <Row>
          <Spinner size="sm" label="Loading small" />
          <Spinner size="md" label="Loading" />
          <Spinner size="lg" label="Loading large" />
        </Row>
        <ProgressBar value={60} label="Backup progress" />
        <ProgressBar indeterminate label="Working" />
        <Skeleton height="48px" borderRadius="12px" />
      </Section>

      <Section title="Typography">
        <Heading level={1}>Heading 1 (26)</Heading>
        <Heading level={2}>Heading 2 (20)</Heading>
        <Heading level={3}>Heading 3 (17)</Heading>
        <Text>Body text with a secondary hint below.</Text>
        <Text look="small">Small secondary text.</Text>
        <Text look="mono">192.168.1.20</Text>
      </Section>
    </main>
  );
}
