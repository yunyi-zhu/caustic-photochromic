// Headless CLI driver for the Caustic-Design Target_Surface stage.
//
// Subcommands (mirroring the original Qt GUI actions):
//   vertices  File -> Save Vertices        (light-origin points for interpolation)
//   optimize  Algorithm -> Run Target Optimization + File -> Save Model
//
// The model is a thin box whose subdivided front face points along +X;
// the receiver (focal) plane sits at +X. Light travels along +X.

#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>

#include "SurfaceModel.h"
#include "targetoptimization.h"
#include "rendering.h"

static void usage()
{
    std::cerr <<
        "usage:\n"
        "  caustic_surface vertices --model lens.obj --out lightorigin.dat\n"
        "      Export the front-face (non-edge) vertex positions in caustic\n"
        "      domain coordinates; feed these to `caustic_ot interp`.\n"
        "\n"
        "  caustic_surface optimize --model lens.obj --receiver interpolated.dat \\\n"
        "                           --focal-x 40 [--light-x -20.2] --out lens_out.stl\n"
        "      Run the Ceres target optimization and export the deformed lens.\n"
        "      --focal-x is the receiver plane distance in model units\n"
        "      (model spans [-1,1] in y/z before internal scaling).\n"
        "      --light-x places a point light source on the optical axis at the\n"
        "      given x (model units, negative = behind the flat entry face);\n"
        "      omit it for parallel rays (sunlight).\n";
}

static std::string arg_value(int argc, char** argv, const std::string& key,
                             const std::string& fallback = "", bool required = false)
{
    for (int i = 2; i + 1 < argc; ++i)
        if (key == argv[i]) return std::string(argv[i + 1]);
    if (required)
    {
        std::cerr << "missing required argument: " << key << std::endl;
        usage();
        std::exit(2);
    }
    return fallback;
}

int main(int argc, char** argv)
{
    google::InitGoogleLogging(argv[0]);

    if (argc < 2)
    {
        usage();
        return 2;
    }

    const std::string cmd = argv[1];

    if (cmd == "vertices")
    {
        const std::string model_path = arg_value(argc, argv, "--model", "", true);
        const std::string out        = arg_value(argc, argv, "--out", "", true);

        Model model;
        model.loadModel(model_path);
        if (model.meshes.empty())
        {
            std::cerr << "failed to load model " << model_path << std::endl;
            return 1;
        }

        model.meshes[0].exportVertices(out, model.surfaceSize);
        std::cout << "wrote " << model.meshes[0].faceVertices.size()
                  << " light-origin points to " << out << std::endl;
        return 0;
    }

    if (cmd == "optimize")
    {
        const std::string model_path = arg_value(argc, argv, "--model", "", true);
        const std::string receiver   = arg_value(argc, argv, "--receiver", "", true);
        const std::string out        = arg_value(argc, argv, "--out", "", true);
        // focal-x is given in exported model units; internally the model is
        // scaled by surfaceSize (model file [-1,1] -> internal [-5,5]).
        const double focal_x         = std::atof(arg_value(argc, argv, "--focal-x", "8").c_str());

        Model model;
        model.loadModel(model_path);
        if (model.meshes.empty())
        {
            std::cerr << "failed to load model " << model_path << std::endl;
            return 1;
        }

        model.setFocalPlanePosX(float(focal_x * model.surfaceSize));
        model.updateTargetPlaneRotationMatrix();

        // optional point light source on the optical axis (model units);
        // must be set before loadReceiverLightPoints (which runs fresnelMapping)
        const std::string light_x_str = arg_value(argc, argv, "--light-x", "");
        if (!light_x_str.empty())
        {
            const double light_x = std::atof(light_x_str.c_str());
            model.setPointSource(float(light_x * model.surfaceSize), 0.0f, 0.0f);
            std::cout << "point light source at x = " << light_x
                      << " model units" << std::endl;
        }

        model.loadReceiverLightPoints(receiver);
        if (model.receiverLightPositions.size() != model.meshes[0].faceVertices.size())
        {
            std::cerr << "receiver point count (" << model.receiverLightPositions.size()
                      << ") does not match front-face vertex count ("
                      << model.meshes[0].faceVertices.size() << ")" << std::endl;
            return 1;
        }

        std::cout << "running target optimization with EDIR " << EDIR_WEIGHT
                  << ", EREG " << EREG_WEIGHT << std::endl;

        Renderer renderer;
        TargetOptimization optimizer;
        optimizer.runOptimization(&model, &renderer);

        model.exportModel(out);
        return 0;
    }

    usage();
    return 2;
}
