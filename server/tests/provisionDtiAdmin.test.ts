import { describe, expect, it } from "vitest";
import {
  getDtiAdminInputFromEnvironment,
  getProvisioningMode,
  isDtiAdminProvisioningRequested,
  createSingleAdminGuardIndex,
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
  RENDER_SERVICE_ID: "srv-production-service",
  RENDER_SERVICE_NAME: "havestra-ecommerce",
  RENDER_SERVICE_TYPE: "web",
  DTI_ADMIN_EXPECTED_RENDER_SERVICE_ID: "srv-production-service",
  DTI_ADMIN_EXPECTED_MONGODB_AUTHORITY: "cluster.example.test",
  RENDER_GIT_BRANCH: "havestra-release-candidate",
  RENDER_GIT_REPO_SLUG: "JPhermosura/havestra-ecommerce",
  IS_PULL_REQUEST: "false",
  MONGODB_URI: mongoUri,
});

describe("one-time DTI Admin provisioning safeguards", () => {
  it("only requests startup provisioning when its mode variable is present", () => {
    expect(isDtiAdminProvisioningRequested({})).toBe(false);
    expect(
      isDtiAdminProvisioningRequested({
        DTI_ADMIN_PROVISION_MODE: "check",
      })
    ).toBe(true);
    expect(
      isDtiAdminProvisioningRequested({
        DTI_ADMIN_PROVISION_MODE: "invalid",
      })
    ).toBe(true);
  });

  it("supports a credential-free count-only mode", () => {
    expect(getProvisioningMode({ DTI_ADMIN_PROVISION_MODE: "check" })).toBe(
      "check"
    );
  });

  it("requires explicit approval before create mode", () => {
    expect(() =>
      getProvisioningMode({ DTI_ADMIN_PROVISION_MODE: "create" })
    ).toThrow(/approval is missing/);
    expect(
      getProvisioningMode({
        DTI_ADMIN_PROVISION_MODE: "create",
        DTI_ADMIN_PROVISION_APPROVAL: "PROVISION DTI ADMIN",
      })
    ).toBe("create");
  });

  it("creates the single-Admin guard index when no prior marker exists", async () => {
    let createdIndex:
      | {
          keys: { role: 1 };
          options: {
            name: string;
            unique: true;
            partialFilterExpression: { role: "admin" };
          };
        }
      | undefined;

    await createSingleAdminGuardIndex({
      listIndexes: () => ({ toArray: async () => [] }),
      createIndex: async (keys, options) => {
        createdIndex = { keys, options };
        return options.name;
      },
    });

    expect(createdIndex).toEqual({
      keys: { role: 1 },
      options: {
        name: "dti_admin_singleton",
        unique: true,
        partialFilterExpression: { role: "admin" },
      },
    });
  });

  it("refuses a second provisioning attempt when the guard index exists", async () => {
    let createIndexCalls = 0;

    await expect(
      createSingleAdminGuardIndex({
        listIndexes: () => ({
          toArray: async () => [{ name: "dti_admin_singleton" }],
        }),
        createIndex: async () => {
          createIndexCalls += 1;
          return "dti_admin_singleton";
        },
      })
    ).rejects.toThrow(/Admin provisioning guard already exists/);
    expect(createIndexCalls).toBe(0);
  });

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
      environment: renderEnvironment(
        "mongodb+srv://cluster.example.test/other"
      ),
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
      name: "different Render service ID",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        RENDER_SERVICE_ID: "srv-another-service",
      },
    },
    {
      name: "different repository",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        RENDER_GIT_REPO_SLUG: "another/repository",
      },
    },
    {
      name: "different branch",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        RENDER_GIT_BRANCH: "main",
      },
    },
    {
      name: "missing expected Render service ID",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        DTI_ADMIN_EXPECTED_RENDER_SERVICE_ID: undefined,
      },
    },
    {
      name: "missing expected MongoDB authority",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        DTI_ADMIN_EXPECTED_MONGODB_AUTHORITY: undefined,
      },
    },
    {
      name: "different MongoDB authority",
      environment: {
        ...renderEnvironment("mongodb+srv://other.example.test/havestra"),
      },
    },
    {
      name: "Cron service",
      environment: {
        ...renderEnvironment("mongodb+srv://cluster.example.test/havestra"),
        RENDER_SERVICE_TYPE: "cron",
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

  it("loads noninteractive credentials from the environment without logging them", () => {
    expect(
      getDtiAdminInputFromEnvironment({
        DTI_ADMIN_EMAIL: validAdminInput.email,
        DTI_ADMIN_PHONE: validAdminInput.phone,
        DTI_ADMIN_NAME: validAdminInput.name,
        DTI_ADMIN_PASSWORD: validAdminInput.password,
        DTI_ADMIN_PASSWORD_CONFIRMATION: validAdminInput.passwordConfirmation,
      })
    ).toEqual({
      email: "dti.evaluator@example.test",
      phone: "09123456780",
      name: "DTI Evaluator",
      password: validAdminInput.password,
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
