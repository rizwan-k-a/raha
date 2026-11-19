# RAHA Design System

RAHA is a clinical evidence workstation where TVA bureaucracy provides structure and the Yggdrasil metaphor provides continuity. The UI uses a deep void background, restrained panel surfaces, emerald evidence paths, gold Nexus emphasis, cyan historical states, and a compact mono voice for measurements and identifiers.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--void` | `#040806` | Application background |
| `--terminal` | `#0A140F` | Elevated surfaces |
| `--forest` | `#102019` | Secondary panels |
| `--emerald` | `#10B981` | Active / verified evidence |
| `--filament` | `#34D399` | Graph highlights |
| `--gold` | `#F59E0B` | Nexus emphasis and actions |
| `--cyan` | `#06B6D4` | Historical / sealed states |
| `--crimson` | `#EF4444` | Destructive lifecycle operations |
| `--muted` | `#9CA3AF` | Supporting information |
| `--primary-text` | `#ECFDF5` | Primary readable text |
| `--border` | `#23352D` | Dividers and panel edges |

## Typography

Space Grotesk is used for clinical hierarchy and labels. DM Mono is used for IDs, timestamps, state labels, integrity references, and system metadata. Body copy is kept short and scannable in operational surfaces.

## Interaction

Every action emits a visible local state change or a toast. Destructive lifecycle operations use a preview/confirmation pattern. The product is explicitly a frontend-only synthetic demonstration; cryptographic and identity surfaces never imply production security.
