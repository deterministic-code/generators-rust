import { fill } from "@deterministic-code/generators-common/fill";
import type { GenerateContext } from "@deterministic-code/generators-common/generate-context";
import { content, type GenerateEntry } from "@deterministic-code/generators-common/generate-entry";
import {
  crudConvention,
  serviceHasTag,
} from "@deterministic-code/generators-common/spec-types";
import {
  DeterministicParser,
  SERVICES_YAML,
  type IDeterministic,
  type ParsedService,
  type Type,
} from "./specification-parser.ts";
import { toNative } from "./deterministic-type-converter.ts";
import { genericTmpl } from "./resources/services.ts";
import { Emit } from "./emit.ts";

const CRUD_TAG = "crud_service";
const CUSTOM_TAG = "custom_service";

class Generator extends Emit {
  from(deterministic: IDeterministic): GenerateEntry[] {
    const typesByName = new Map(
      deterministic.expandedTypes.map((t) => [t.name, t]),
    );
    return deterministic.services.services.flatMap((svc) => {
      const kind = this.kind(svc);
      if (kind === "skip") return [];
      return [this.crud(svc, typesByName)];
    });
  }

  private kind(svc: ParsedService): "crud" | "skip" {
    const crud = serviceHasTag(svc, CRUD_TAG);
    const custom = serviceHasTag(svc, CUSTOM_TAG);
    if (crud && custom) {
      throw new Error(`service '${svc.name}' has both ${CRUD_TAG} and ${CUSTOM_TAG}`);
    }
    if (crud) return "crud";
    if (custom) return "skip";
    throw new Error(
      `service '${svc.name}': no generator for tags [${svc.tags.join(", ")}]`,
    );
  }

  private crud(
    svc: ParsedService,
    typesByName: Map<string, Type>,
  ): GenerateEntry {
    if (svc.types.length !== 1) {
      throw new Error(`service '${svc.name}' needs exactly one bound type`);
    }
    const boundName = svc.types[0]!;
    const bound = typesByName.get(boundName);
    if (bound === undefined) {
      throw new Error(`service '${svc.name}': unknown type '${boundName}'`);
    }
    const typeName = this.casing.convertTypes(boundName);
    const structName = this.casing.serviceClassName(svc.name);
    const getBy: Record<string, string>[] = [];
    let updateBy: Record<string, string> | undefined;
    let deleteBy: Record<string, string> | undefined;
    for (const method of svc.methods) {
      const convention = crudConvention(method, bound);
      const methodName = this.casing.convertFields(method.name);
      if (convention.kind === "get_by") {
        const field = bound.fields.find((f) => f.name === convention.field)!;
        getBy.push({
          method: methodName,
          param: this.casing.convertFields(convention.field),
          paramType: toNative(field.type),
          field: this.casing.convertFields(convention.field),
        });
      } else if (convention.kind === "update_by") {
        updateBy = { method: methodName };
      } else {
        deleteBy = { method: methodName };
      }
    }
    return content(
      this.imports.service(svc.name),
      fill(genericTmpl, {
        structName,
        typeName,
        getBy,
        updateBy,
        deleteBy,
      }),
    );
  }
}

export const generate = async (
  ctx: GenerateContext,
): Promise<GenerateEntry[]> => {
  await ctx.reader.read(SERVICES_YAML);
  const generator = new Generator(ctx.settings);
  return generator.from(
    await DeterministicParser(ctx.reader).parse(ctx.settings),
  );
};
