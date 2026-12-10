import { describe, expect, it } from "vitest";
import {
  normalizeDtiAdminInput,
  resolveProvisioningMongoUri,
} from "../scripts/provision-dti-admin.js";

const validAdminInput = {
  email: "  DTI.Evaluator@example.test ",
  phone: " 09123456780 ",
  name: " DTI Evaluator ",
  password: "a-secure-synthetic-passphrase",
  passwordConfirmation: "a-secure-synthetic-passphrase",
};
const renderEnvironment = (mongoUri: string) => ({
  NODE_ENV: "production",
  RENDER: "true",
  RENDER_SERVICE_NAME: "havestra-ecommerce",
  RENDER_SERVICE_TYPE: "web",
  RENDER_GIT_BRANCH: "havestra-release-candidate",
  RENDER_GIT_REPO_SLUG: "JPhermosura/havestra-ecommerce",
  IS_PULL_REQUEST: "false",
  MONGODB_URI: mongoUri,
});

describe("one-time DTI Admin provisioning safeguards", () => {
  it("accepts only the production havestra MongoDB target", () => {
    const uri = "mongodb+srv://cluster.example.test/havestra?retryWrites=true";

    expect(resolveProvisioningMongoUri(renderEnvironment(uri))).toBe(uri);
  });

  it.each([
    {
      name: "non-production environment",
      environment: {
        ...renderEnvironment("mongodb://db.example.test/havestra"),
        NODE_ENV: "test",
      },
    },
    {
      name: "local MongoDB",
      environment: renderEnvironment("mongodb://127.0.0.1:27017/havestra"),
    },
    {
      name: "wrong database",
      environment: renderEnvironment("mongodb+srv://cluster.example.test/other"),
    },
    {
      name: "missing production URI",
      environment: { ...renderEnvironment(""), MONGODB_URI: undefined },
    },
    {
      name: "different Render service",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        RENDER_SERVICE_NAME: "another-service",
      },
    },
    {
      name: "pull request preview",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        IS_PULL_REQUEST: "true",
      },
    },
  ])("rejects $name before connecting", ({ environment }) => {
    expect(() => resolveProvisioningMongoUri(environment)).toThrow();
  });

  it("normalizes the supplied account fields without weakening phone validation", () => {
    expect(normalizeDtiAdminInput(validAdminInput)).toEqual({
      email: "dti.evaluator@example.test",
      phone: "09123456780",
      name: "DTI Evaluator",
      password: "a-secure-synthetic-passphrase",
    });
  });

  it("rejects short passwords and mismatched confirmations", () => {
    expect(() =>
      normalizeDtiAdminInput({
        ...validAdminInput,
        password: "short",
        passwordConfirmation: "short",
      })
    ).toThrow(/14 and 72/);

    expect(() =>
      normalizeDtiAdminInput({
        ...validAdminInput,
        passwordConfirmation: "different-secure-passphrase",
      })
    ).toThrow(/do not match/);
  });
});
