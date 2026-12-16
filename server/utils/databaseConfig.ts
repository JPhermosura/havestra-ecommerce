const qaDatabaseName = "havestra_qa";
const qaDatabasePort = 27017;
const productionDatabaseName = "havestra";

function isLocalMongoHost(uri: string) {
  let hostname: string;
  try {
    hostname = new URL(uri).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    throw new Error("MONGODB_URI must be a valid MongoDB connection string.");
  }

  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "localhost.localdomain" ||
    hostname === "::1" ||
    /^127\./.test(hostname)
  );
}

export function resolveMongoUri(environment: NodeJS.ProcessEnv = process.env) {
  if (
    environment.DATABASE_ENV === "qa" &&
    environment.NODE_ENV !== "development"
  ) {
    throw new Error("DATABASE_ENV=qa is only permitted in development.");
  }

  if (environment.NODE_ENV === "production") {
    const mongoUri = environment.MONGODB_URI?.trim();
    if (!mongoUri) {
      throw new Error("MONGODB_URI must be configured in production.");
    }
    let parsedUri: URL;
    try {
      parsedUri = new URL(mongoUri);
    } catch {
      throw new Error("MONGODB_URI must be a valid MongoDB connection string.");
    }
    if (isLocalMongoHost(mongoUri)) {
      throw new Error(
        "Production MONGODB_URI must point to a remote database."
      );
    }
    let databaseName: string;
    try {
      databaseName = decodeURIComponent(parsedUri.pathname.replace(/^\/+/, ""));
    } catch {
      throw new Error("The production MongoDB database name is invalid.");
    }
    if (
      (parsedUri.protocol !== "mongodb:" &&
        parsedUri.protocol !== "mongodb+srv:") ||
      databaseName !== productionDatabaseName ||
      (parsedUri.searchParams.has("dbName") &&
        parsedUri.searchParams.get("dbName") !== productionDatabaseName)
    ) {
      throw new Error(
        "Production MONGODB_URI must target database havestra."
      );
    }
    return mongoUri;
  }

  if (environment.NODE_ENV !== "development") {
    throw new Error("NODE_ENV must be development or production to start the server.");
  }
  if (environment.DATABASE_ENV !== "qa") {
    throw new Error("Set DATABASE_ENV=qa before starting the development server.");
  }

  const mongoUri = environment.MONGODB_URI?.trim();
  if (!mongoUri || environment.MONGO_URI?.trim()) {
    throw new Error(
      "Configure only MONGODB_URI for the dedicated local QA database."
    );
  }
  assertQaMongoUri(mongoUri);
  return mongoUri;
}

export function assertQaMongoUri(uri: string) {
  let parsedUri: URL;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new Error("The QA MongoDB URI is invalid.");
  }

  const hostname = parsedUri.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsedUri.pathname.replace(/^\/+/, ""));
  } catch {
    throw new Error("The QA MongoDB database name is invalid.");
  }

  if (
    parsedUri.protocol !== "mongodb:" ||
    !isLocalMongoHost(uri) ||
    (parsedUri.port && Number(parsedUri.port) !== qaDatabasePort) ||
    (parsedUri.searchParams.has("dbName") &&
      parsedUri.searchParams.get("dbName") !== qaDatabaseName) ||
    databaseName !== qaDatabaseName
  ) {
    throw new Error(
      "QA MongoDB must use a loopback host, port 27017, and database havestra_qa."
    );
  }

  return {
    host: hostname,
    port: parsedUri.port ? Number(parsedUri.port) : qaDatabasePort,
    databaseName,
  };
}

export function assertQaMongoConnection(connection: {
  host?: string;
  port?: number;
  name?: string;
}) {
  const host = connection.host?.replace(/^\[|\]$/g, "").toLowerCase();
  const port = connection.port;
  if (
    !host ||
    !(
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "localhost.localdomain" ||
      host === "::1" ||
      /^127\./.test(host)
    ) ||
    port !== qaDatabasePort ||
    connection.name !== qaDatabaseName
  ) {
    throw new Error(
      "Connected MongoDB target failed the local QA host and database verification."
    );
  }
}
