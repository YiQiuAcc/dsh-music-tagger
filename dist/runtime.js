/** Resolve the effective working directory for an agent tool invocation. */
export async function cwdFor(runtime, exec) {
    const workingDirectory = runtime.getWorkingDirectory();
    if (workingDirectory !== undefined && exec.agent !== undefined) {
        return await workingDirectory.ensure(exec.agent, exec.signal);
    }
    return process.cwd();
}
//# sourceMappingURL=runtime.js.map